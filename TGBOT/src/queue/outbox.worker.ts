import { publicSiteUrl } from '../render/home.renderer.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BotEnv } from '../config/env.schema.ts';
import type { BotData } from '../data/bot-data.service.ts';
import type { TelegramApi } from '../telegram/telegram-api.client.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { must, sleep } from '../lib/database.client.ts';
import { CircuitBreaker } from './circuit-breaker.policy.ts';
import { TokenBucket } from './rate-limiter.policy.ts';
import type { MessageLog } from '../chat/message-log.service.ts';
import { backoffMs, decideRetry } from './retry.policy.ts';
import { parseJob, type OutboxRow } from './outbox-job.schemas.ts';
import { miniAppLinkIfReady } from '../registration/registration.handlers.ts';
import { executeJob, type HandlerResult } from './job-handlers.service.ts';

/**
 * Последовательный воркер очереди (6.13 а): берёт задачу, отправляет, дожидается ответа
 * Telegram, фиксирует результат и только потом берёт следующую. Ошибка одной задачи не
 * останавливает очередь. Глобальный лимит — в памяти, паузы чатов — в БД.
 */
export type WorkerMetrics = {
  sent: number;
  failed: number;
  lastError: string | null;
  lastErrorAt: string | null;
  breaker: string;
  lastClaimAt: string | null;
};

export class OutboxWorker {
  private readonly db: SupabaseClient;
  private readonly data: BotData;
  private readonly api: TelegramApi;
  private readonly env: BotEnv;
  private readonly id: string;
  private readonly limiter: TokenBucket;
  private readonly messages: MessageLog | null;
  private readonly breaker = new CircuitBreaker(5, 30_000);
  private readonly abort = new AbortController();
  private running = false;
  private loop: Promise<void> | null = null;
  readonly metrics: WorkerMetrics = { sent: 0, failed: 0, lastError: null, lastErrorAt: null, breaker: 'closed', lastClaimAt: null };

  constructor(deps: { db: SupabaseClient; data: BotData; api: TelegramApi; env: BotEnv; workerId: string; limiter: TokenBucket; messages?: MessageLog }) {
    this.db = deps.db;
    this.data = deps.data;
    this.api = deps.api;
    this.env = deps.env;
    this.id = deps.workerId;
    this.limiter = deps.limiter;
    this.messages = deps.messages ?? null;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = this.run();
  }

  /** Graceful shutdown: текущая задача доводится до конца, затем цикл останавливается. */
  async stop(): Promise<void> {
    this.running = false;
    this.abort.abort();
    await this.loop;
  }

  private async run(): Promise<void> {
    while (this.running) {
      try {
        const state = await this.tick();
        if (state === 'idle') await sleep(400, this.abort.signal);
      } catch (error) {
        this.note(error);
        logger.error('worker.loop_failed', { error });
        await sleep(2000, this.abort.signal);
      }
    }
  }

  /** Один шаг: размыкатель → глобальный лимит → взять задачу → выполнить. Публичен для тестов. */
  async tick(): Promise<'idle' | 'processed' | 'paused'> {
    const wait = this.breaker.waitMs(Date.now());
    this.metrics.breaker = this.breaker.state(Date.now());
    if (wait > 0) {
      await sleep(Math.min(wait, 1000), this.abort.signal);
      return 'paused';
    }
    let tokenWait = this.limiter.tryTake(Date.now());
    while (tokenWait > 0 && !this.abort.signal.aborted) {
      await sleep(tokenWait, this.abort.signal);
      tokenWait = this.limiter.tryTake(Date.now());
    }
    const jobs = must(
      await this.db.rpc('claim_outbox_jobs', {
        p_worker: this.id,
        p_limit: 1,
        p_lease_seconds: Math.ceil(this.env.BOT_HTTP_TIMEOUT_MS / 1000) * 2 + 30,
      }),
      'outbox.claim',
    ) as OutboxRow[];
    this.metrics.lastClaimAt = new Date().toISOString();
    const job = jobs[0];
    if (!job) return 'idle';
    await this.process(job);
    return 'processed';
  }

  private note(error: unknown): void {
    this.metrics.failed += 1;
    this.metrics.lastError = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
    this.metrics.lastErrorAt = new Date().toISOString();
  }

  private async fail(job: OutboxRow, outcome: string, error: string, opts: { http?: number | null; delayMs?: number; chatPauseMs?: number | null; possibleDuplicate?: boolean } = {}) {
    const status = must(
      await this.db.rpc('fail_outbox_job', {
        p_job_id: job.id,
        p_worker: this.id,
        p_outcome: outcome,
        p_error: error.slice(0, 500),
        p_http_status: opts.http ?? null,
        p_delay_ms: opts.delayMs ?? null,
        p_chat_pause_ms: opts.chatPauseMs ?? null,
        p_possible_duplicate: opts.possibleDuplicate ?? false,
      }),
      'outbox.fail',
    ) as string;
    if (status === 'dead') logger.warn('worker.job_dead', { job: job.id, kind: job.kind, error });
    return status;
  }

  private async process(job: OutboxRow): Promise<void> {
    const parsed = parseJob(job.kind, job.payload);
    if (!parsed) {
      await this.fail(job, 'dead', 'payload не прошёл проверку схемы');
      return;
    }
    // SEC-5 / 6.1: подписка владельца турнира проверяется перед каждой задачей
    if (job.tournament_id && !(await this.data.ownerSubscriptionActive(job.tournament_id))) {
      await this.fail(job, 'blocked_subscription', 'подписка организатора истекла');
      return;
    }

    let result: HandlerResult;
    try {
      result = await executeJob(parsed, { api: this.api, data: this.data, miniAppUrl: (qid) => miniAppLinkIfReady(this.env, `reg_${qid}`), siteUrl: publicSiteUrl(this.env.APP_BASE_URL) });
    } catch (error) {
      this.note(error);
      logger.error('worker.handler_failed', { job: job.id, kind: job.kind, error });
      await this.fail(job, 'retry', 'внутренняя ошибка обработчика', { delayMs: backoffMs(job.attempts) });
      return;
    }

    if (result.type === 'sent') {
      // Свои сообщения тоже в журнал тем — /clear удалит и их
      if (result.where && result.messageId) this.messages?.record(result.where.chatId, result.where.threadId, result.messageId);
      const ok = must(
        await this.db.rpc('complete_outbox_job', {
          p_job_id: job.id,
          p_worker: this.id,
          p_message_id: result.messageId,
          p_chat_min_interval_ms: this.env.BOT_CHAT_MIN_INTERVAL_MS,
          p_group_per_minute: this.env.BOT_GROUP_MAX_PER_MINUTE,
          p_note: result.note ?? null,
        }),
        'outbox.complete',
      ) as boolean;
      if (!ok) logger.warn('worker.lease_lost', { job: job.id, kind: job.kind });
      this.metrics.sent += 1;
      this.breaker.recordSuccess();
      return;
    }

    if (result.type === 'skip') {
      if (result.bindingId && result.outcome === 'skipped_no_binding') logger.info('worker.binding_inactive', { job: job.id });
      await this.fail(job, result.outcome, result.reason);
      return;
    }

    const decision = decideRetry(result.failure, {
      attempts: job.attempts,
      priority: job.priority,
      uncertainAttempts: job.uncertain_attempts,
      isPrivateChat: (job.chat_id ?? 0) > 0,
      operation: result.operation,
    });
    this.note(new Error(`${result.failure.kind}: ${result.failure.description}`));
    if (decision.countsForBreaker && this.breaker.recordFailure(Date.now())) {
      logger.error('worker.circuit_open', { failures: this.breaker.failuresInRow(), last: result.failure.kind });
    }
    if (decision.migrateToChatId !== null && job.chat_id !== null) {
      await this.data.migrateChat(job.chat_id, decision.migrateToChatId);
      logger.info('worker.chat_migrated', { job: job.id });
    }
    if (decision.deactivateBinding && result.bindingId) await this.data.deactivateBinding(result.bindingId, decision.deactivateBinding);
    else if (decision.deactivateBinding && job.chat_id !== null && job.chat_id < 0) await this.data.deactivateChat(job.chat_id, decision.deactivateBinding);
    if (decision.outcome === 'blocked' && job.recipient_telegram_id) await this.data.markBlocked(job.recipient_telegram_id);
    await this.fail(job, decision.outcome, `${result.failure.kind}: ${result.failure.description}`, {
      http: result.failure.status,
      delayMs: decision.delayMs,
      chatPauseMs: decision.chatPauseMs,
      possibleDuplicate: decision.possibleDuplicate,
    });
  }
}

/** Фоновый reaper (6.13 е): задачи упавшего воркера возвращаются в очередь. */
export function startReaper(db: SupabaseClient, signal: AbortSignal, everyMs = 30_000): Promise<void> {
  return (async () => {
    while (!signal.aborted) {
      try {
        const n = must(await db.rpc('reap_stale_outbox_jobs'), 'outbox.reap') as number;
        if (n > 0) logger.warn('reaper.returned_jobs', { count: n });
      } catch (error) {
        logger.error('reaper.failed', { error });
      }
      await sleep(everyMs, signal);
    }
  })();
}
