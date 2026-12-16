import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';

/**
 * Постановка задач бота с сайта (6.13). Сайт никогда не вызывает Telegram API: задача уходит
 * в bot_outbox, бот отправляет её с паузами, ретраями и склейкой. Подписка владельца турнира
 * проверяется при постановке (здесь) и перед отправкой (в боте) — SEC-5, SEC-29.
 */
export const PRIORITY = { critical: 100, normal: 50, background: 10 } as const;

export type EnqueueInput = {
  kind: 'teamlist_publish' | 'teamlist_delete' | 'lobby_publish' | 'lobby_delete' | 'send_photo' | 'send_text' | 'lobby_dm';
  payload: Record<string, unknown>;
  priority: number;
  chatId: number;
  tournamentId: string;
  dedupeKey?: string | null;
  /** Личное сообщение: при 403 задача ждёт, пока человек нажмёт /start */
  recipient?: number | null;
  runAfter?: string | null;
  expiresAt?: string | null;
  createdBy: string | null;
};

export async function ownerSubscriptionActive(tournamentId: string): Promise<boolean> {
  const t = unwrapMaybe(await getDb().from('tournaments').select('owner_id').eq('id', tournamentId).maybeSingle(), 'outbox.owner') as { owner_id: string } | null;
  if (!t) return false;
  return unwrap(await getDb().rpc('is_subscription_active', { p_user_id: t.owner_id }), 'outbox.subscription') as boolean;
}

export async function enqueueBotJob(input: EnqueueInput): Promise<number> {
  if (!(await ownerSubscriptionActive(input.tournamentId))) throw new AppError('subscription_expired', 'Подписка организатора истекла — отправка через бота недоступна');
  const res = unwrap(
    await getDb().rpc('enqueue_outbox_job', {
      p_kind: input.kind,
      p_payload: input.payload,
      p_priority: input.priority,
      p_dedupe_key: input.dedupeKey ?? null,
      p_chat_id: input.chatId,
      p_tournament_id: input.tournamentId,
      p_recipient_telegram_id: input.recipient ?? null,
      p_run_after: input.runAfter ?? null,
      p_expires_at: input.expiresAt ?? null,
      p_jitter: true,
      p_created_by: input.createdBy,
    }),
    'outbox.enqueue',
  ) as { ok: boolean; job_id?: number; error?: string };
  if (!res.ok || typeof res.job_id !== 'number') {
    logger.error('outbox.enqueue_rejected', { kind: input.kind, error: res.error });
    throw new AppError('internal');
  }
  return res.job_id;
}

/**
 * Сообщения площадки без турнира (отклики комьюнити): подписка организатора не нужна,
 * поэтому только личные сообщения тем, кто сам пользуется ботом и приложением.
 */
export async function enqueuePlatformDm(input: { telegramUserId: number; text: string; dedupeKey: string; keyboard?: unknown }): Promise<void> {
  const res = unwrap(
    await getDb().rpc('enqueue_outbox_job', {
      p_kind: 'send_text',
      p_payload: { chat_id: input.telegramUserId, text: input.text, ...(input.keyboard ? { keyboard: input.keyboard } : {}) },
      p_priority: PRIORITY.normal,
      p_dedupe_key: input.dedupeKey,
      p_chat_id: input.telegramUserId,
      p_tournament_id: null,
      p_recipient_telegram_id: input.telegramUserId,
      p_run_after: null,
      p_expires_at: new Date(Date.now() + 48 * 3600_000).toISOString(),
      p_jitter: true,
      p_created_by: null,
    }),
    'outbox.platform_dm',
  ) as { ok: boolean; error?: string };
  if (!res.ok) logger.error('outbox.platform_dm_rejected', { error: res.error });
}
