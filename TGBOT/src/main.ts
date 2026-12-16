import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { parseBotEnv } from './config/env.schema.ts';
import { logger, setLogLevel } from './lib/app-logger.logger.ts';
import { createDb, sleep } from './lib/database.client.ts';
import { TelegramApi } from './telegram/telegram-api.client.ts';
import { BotData } from './data/bot-data.service.ts';
import { ChatAdminCheck } from './security/chat-admin.service.ts';
import { FloodGuard } from './security/flood-guard.policy.ts';
import { ChatMembership } from './security/chat-membership.service.ts';
import { TokenBucket } from './queue/rate-limiter.policy.ts';
import { OutboxWorker, startReaper } from './queue/outbox.worker.ts';
import { startAdventAnnouncer } from './runtime/advent-announcer.service.ts';
import { startProofRechecker } from './proof/proof.handlers.ts';
import { startRegistrationProcessor } from './registration/registration.handlers.ts';
import { installDefaultMenus } from './commands/menu.service.ts';
import { acquireLock, releaseLock, runHeartbeat } from './runtime/runtime-lock.service.ts';
import { routeUpdate } from './updates/update.router.ts';
import { runPolling } from './updates/polling.runner.ts';
import { startWebhook } from './updates/webhook.server.ts';
import { startHealthServer } from './health/health.server.ts';
import type { BotContext } from './updates/bot-context.types.ts';
import { MessageLog } from './chat/message-log.service.ts';
import { ChatTracker } from './chat/chat-tracker.service.ts';
import { ProofAntispam } from './proof/proof-antispam.policy.ts';
import { GoogleSheets, parseServiceAccount } from './sheets/google-sheets.client.ts';
import { startPaymentSheets } from './payments/payment-sheet.service.ts';
import { startDailyBackup } from './backup/backup.service.ts';
import { publicSiteUrl } from './render/home.renderer.ts';

/**
 * TGBOT: один экземпляр (аренда в БД), приём обновлений (polling или webhook — одно из двух),
 * воркер очереди bot_outbox, reaper зависших задач, healthcheck. Graceful shutdown по SIGTERM.
 */
async function main(): Promise<void> {
  const parsed = parseBotEnv(process.env);
  if (!parsed.ok) {
    console.error(JSON.stringify({ level: 'error', app: 'tgbot', event: 'env.invalid', issues: parsed.issues }));
    process.exit(1);
  }
  const env = parsed.env;
  setLogLevel(env.LOG_LEVEL);

  const db = createDb(env);
  const api = new TelegramApi({ token: env.TELEGRAM_BOT_TOKEN, timeoutMs: env.BOT_HTTP_TIMEOUT_MS });
  const me = await api.service<{ id: number; username: string }>('getMe', {});
  if (!me.ok) {
    logger.error('startup.getme_failed', { kind: me.failure.kind });
    process.exit(1);
  }
  if (me.result.username.toLowerCase() !== env.TELEGRAM_BOT_USERNAME.toLowerCase()) {
    logger.error('startup.username_mismatch', { expected: env.TELEGRAM_BOT_USERNAME, actual: me.result.username });
    process.exit(1);
  }

  const holder = `${hostname()}-${process.pid}-${randomBytes(3).toString('hex')}`.slice(0, 100);
  if (!(await acquireLock(db, holder))) {
    logger.error('startup.another_instance_running');
    process.exit(1);
  }
  logger.info('startup.lock_acquired', { mode: env.BOT_MODE });

  const data = new BotData(db);
  const messages = new MessageLog();
  const ctx: BotContext = {
    env,
    api,
    data,
    admins: new ChatAdminCheck(api),
    flood: new FloodGuard(),
    membership: new ChatMembership(api, db),
    botId: me.result.id,
    messages,
    tracker: new ChatTracker(),
    antispam: new ProofAntispam(),
  };
  const shutdown = new AbortController();
  const limiter = new TokenBucket(env.BOT_GLOBAL_RATE_PER_SEC, env.BOT_GLOBAL_RATE_PER_SEC, Date.now());
  const workers = Array.from(
    { length: env.WORKER_CONCURRENCY },
    (_, i) => new OutboxWorker({ db, data, api, env, workerId: `${holder}-w${i + 1}`, limiter, messages }),
  );
  let lastPollAt = Date.now();

  await installDefaultMenus(api);

  let stopping = false;
  let webhookServer: Server | null = null;
  let health: Server | null = null;
  const stop = async (reason: string, code = 0) => {
    if (stopping) return;
    stopping = true;
    logger.info('shutdown.start', { reason });
    shutdown.abort();
    webhookServer?.close();
    await Promise.all(workers.map((w) => w.stop()));
    await releaseLock(db, holder);
    health?.close();
    logger.info('shutdown.done');
    process.exit(code);
  };
  process.on('SIGTERM', () => void stop('SIGTERM'));
  process.on('SIGINT', () => void stop('SIGINT'));

  const metrics = () => ({
    mode: env.BOT_MODE,
    sent: workers.reduce((n, w) => n + w.metrics.sent, 0),
    failed: workers.reduce((n, w) => n + w.metrics.failed, 0),
    last_error: workers.map((w) => w.metrics.lastError).find(Boolean) ?? null,
    last_error_at: workers.map((w) => w.metrics.lastErrorAt).find(Boolean) ?? null,
    breaker: workers.map((w) => w.metrics.breaker).find((b) => b !== 'closed') ?? 'closed',
    last_poll_at: new Date(lastPollAt).toISOString(),
  });
  const heartbeat = runHeartbeat(db, holder, metrics, () => void stop('lock_lost', 1), shutdown.signal);
  health = startHealthServer(env.BOT_HEALTH_PORT, () => ({
    ok: !stopping && (env.BOT_MODE === 'webhook' || Date.now() - lastPollAt < 90_000),
    details: metrics(),
  }));

  workers.forEach((w) => w.start());
  const reaper = startReaper(db, shutdown.signal);
  const advent = startAdventAnnouncer(data, shutdown.signal);
  const rechecker = startProofRechecker(ctx, shutdown.signal, sleep);
  const registration = startRegistrationProcessor(ctx, shutdown.signal, sleep);
  const serviceAccount = parseServiceAccount(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  if (env.GOOGLE_SERVICE_ACCOUNT_JSON && !serviceAccount) logger.warn('payments.service_account_invalid');
  const paymentSheets = startPaymentSheets(ctx, serviceAccount ? new GoogleSheets(serviceAccount) : null, publicSiteUrl(env.APP_BASE_URL), shutdown.signal, sleep);
  const backups = startDailyBackup(ctx, shutdown.signal, sleep);
  setInterval(() => {
    ctx.flood.prune(Date.now());
    messages.prune();
  }, 5 * 60_000).unref();

  const handle = (update: unknown) => routeUpdate(ctx, update);
  if (env.BOT_MODE === 'webhook' && env.BOT_WEBHOOK_URL && env.TELEGRAM_WEBHOOK_SECRET) {
    webhookServer = await startWebhook({ api, url: env.BOT_WEBHOOK_URL, secret: env.TELEGRAM_WEBHOOK_SECRET, port: env.BOT_WEBHOOK_PORT, handle });
    await Promise.all([heartbeat, reaper, advent, rechecker, registration, paymentSheets, backups]);
  } else {
    await Promise.all([runPolling(api, handle, shutdown.signal, () => (lastPollAt = Date.now())), heartbeat, reaper, advent, rechecker, registration, paymentSheets, backups]);
  }
}

main().catch((error: unknown) => {
  logger.error('startup.failed', { error });
  process.exit(1);
});
