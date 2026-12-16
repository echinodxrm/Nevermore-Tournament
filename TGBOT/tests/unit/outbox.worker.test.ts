import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import { TelegramApi } from '../../src/telegram/telegram-api.client.ts';
import { OutboxWorker } from '../../src/queue/outbox.worker.ts';
import { TokenBucket } from '../../src/queue/rate-limiter.policy.ts';
import type { BotData, Binding } from '../../src/data/bot-data.service.ts';
import type { BotEnv } from '../../src/config/env.schema.ts';
import type { OutboxRow } from '../../src/queue/outbox-job.schemas.ts';

/**
 * Воркер очереди против поддельного Telegram (локальный HTTP-сервер) и поддельной БД:
 * проверяется вся цепочка «взял → отправил → классифицировал ответ → зафиксировал в БД».
 */
type Scripted = { status: number; body: unknown };
const script = new Map<string, Scripted[]>();
const telegramCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
let server: Server;
let baseUrl = '';

before(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const method = (req.url ?? '').split('/').pop() ?? '';
      telegramCalls.push({ method, params: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown> });
      const next = script.get(method)?.shift() ?? { status: 200, body: { ok: true, result: true } };
      res.writeHead(next.status, { 'content-type': 'application/json' }).end(JSON.stringify(next.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const env = {
  BOT_HTTP_TIMEOUT_MS: 2000,
  BOT_CHAT_MIN_INTERVAL_MS: 1100,
  BOT_GROUP_MAX_PER_MINUTE: 20,
} as unknown as BotEnv;

const BINDING: Binding = {
  id: '11111111-1111-4111-8111-111111111111',
  chat_id: -100777,
  thread_id: 42,
  purpose: 'teamlist',
  tournament_id: '22222222-2222-4222-8222-222222222222',
  group_id: '33333333-3333-4333-8333-333333333333',
  is_active: true,
  label: null,
};

function setup(job: OutboxRow, opts: { subscription?: boolean; published?: { id: string; message_id: number } | null } = {}) {
  telegramCalls.length = 0;
  script.clear();
  const rpcCalls: Array<{ name: string; params: Record<string, unknown> }> = [];
  let claimed = false;
  const db = {
    rpc: async (name: string, params: Record<string, unknown>) => {
      rpcCalls.push({ name, params });
      if (name === 'claim_outbox_jobs') {
        const out = claimed ? [] : [job];
        claimed = true;
        return { data: out, error: null };
      }
      if (name === 'complete_outbox_job') return { data: true, error: null };
      if (name === 'fail_outbox_job') return { data: params.p_outcome === 'retry' ? 'pending' : params.p_outcome, error: null };
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;
  const dataCalls: Array<{ method: string; args: unknown[] }> = [];
  const track = (method: string, result?: unknown) => async (...args: unknown[]) => {
    dataCalls.push({ method, args });
    return result;
  };
  const data = {
    ownerSubscriptionActive: track('ownerSubscriptionActive', opts.subscription ?? true),
    getBinding: track('getBinding', BINDING),
    published: track('published', opts.published ?? null),
    touchPublished: track('touchPublished'),
    savePublished: track('savePublished'),
    markPublishedDeleted: track('markPublishedDeleted'),
    teamlistData: track('teamlistData', {
      tournamentTitle: 'Cup',
      stageName: 'Q',
      groupName: 'A',
      startsAt: null,
      capacity: 2,
      slots: [{ slotNumber: 1, confirmed: true, qualified: false, team: { name: 'Alpha', tag: 'ALP', captainUsername: null } }],
    }),
    lobbyData: track('lobbyData', null),
    markLobbyPublished: track('markLobbyPublished'),
    migrateChat: track('migrateChat'),
    deactivateBinding: track('deactivateBinding'),
    deactivateChat: track('deactivateChat'),
    markBlocked: track('markBlocked'),
  } as unknown as BotData;
  const api = new TelegramApi({ token: '123:test', timeoutMs: 2000, baseUrl });
  const worker = new OutboxWorker({ db, data, api, env, workerId: 'test-worker', limiter: new TokenBucket(1000, 1000, Date.now()) });
  return { worker, rpcCalls, dataCalls };
}

const row = (over: Partial<OutboxRow>): OutboxRow => ({
  id: 1,
  kind: 'send_text',
  priority: 90,
  payload: { chat_id: -100777, thread_id: 42, text: 'Привет', reply_to_message_id: 10 },
  chat_id: -100777,
  tournament_id: null,
  recipient_telegram_id: null,
  attempts: 1,
  max_attempts: 8,
  uncertain_attempts: 0,
  ...over,
});

test('успех: сообщение в тему, реплай, complete с message_id и лимитами чата', async () => {
  const { worker, rpcCalls } = setup(row({}));
  script.set('sendMessage', [{ status: 200, body: { ok: true, result: { message_id: 555 } } }]);
  assert.equal(await worker.tick(), 'processed');
  const call = telegramCalls.find((c) => c.method === 'sendMessage');
  assert.equal(call?.params.parse_mode, 'HTML');
  assert.equal(call?.params.message_thread_id, 42);
  assert.deepEqual(call?.params.reply_parameters, { message_id: 10, allow_sending_without_reply: true });
  const complete = rpcCalls.find((c) => c.name === 'complete_outbox_job');
  assert.equal(complete?.params.p_message_id, 555);
  assert.equal(complete?.params.p_chat_min_interval_ms, 1100);
  assert.equal(complete?.params.p_group_per_minute, 20);
  assert.equal(await worker.tick(), 'idle');
});

test('429: повтор строго через retry_after и пауза всего чата', async () => {
  const { worker, rpcCalls } = setup(row({}));
  script.set('sendMessage', [{ status: 429, body: { ok: false, error_code: 429, description: 'Too Many Requests: retry after 3', parameters: { retry_after: 3 } } }]);
  await worker.tick();
  const fail = rpcCalls.find((c) => c.name === 'fail_outbox_job');
  assert.equal(fail?.params.p_outcome, 'retry');
  assert.equal(fail?.params.p_http_status, 429);
  assert.ok((fail?.params.p_delay_ms as number) >= 3000);
  assert.equal(fail?.params.p_chat_pause_ms, fail?.params.p_delay_ms);
});

test('403 в личном чате: needs_start (после /start задача вернётся в очередь)', async () => {
  const { worker, rpcCalls } = setup(row({ chat_id: 5005, recipient_telegram_id: 5005, payload: { chat_id: 5005, text: 'x' } }));
  script.set('sendMessage', [{ status: 403, body: { ok: false, error_code: 403, description: "Forbidden: bot can't initiate conversation with a user" } }]);
  await worker.tick();
  assert.equal(rpcCalls.find((c) => c.name === 'fail_outbox_job')?.params.p_outcome, 'needs_start');
});

test('/teamlist: правка на месте; сообщение удалили — публикуется новое и запоминается', async () => {
  const job = row({ kind: 'teamlist_publish', priority: 10, payload: { group_id: BINDING.group_id, binding_id: BINDING.id }, tournament_id: BINDING.tournament_id });
  const { worker, rpcCalls, dataCalls } = setup(job, { published: { id: 'p1', message_id: 900 } });
  script.set('editMessageText', [{ status: 400, body: { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' } }]);
  script.set('sendMessage', [{ status: 200, body: { ok: true, result: { message_id: 901 } } }]);
  await worker.tick();
  assert.deepEqual(telegramCalls.map((c) => c.method), ['editMessageText', 'sendMessage']);
  const saved = dataCalls.find((c) => c.method === 'savePublished')?.args[0] as { messageId: number; replaceId: string };
  assert.equal(saved.messageId, 901);
  assert.equal(saved.replaceId, 'p1');
  assert.equal(rpcCalls.find((c) => c.name === 'complete_outbox_job')?.params.p_note, 'republished');
});

test('/teamlist: «message is not modified» — успех без нового сообщения', async () => {
  const job = row({ kind: 'teamlist_publish', priority: 10, payload: { group_id: BINDING.group_id, binding_id: BINDING.id } });
  const { worker, rpcCalls } = setup(job, { published: { id: 'p1', message_id: 900 } });
  script.set('editMessageText', [{ status: 400, body: { ok: false, error_code: 400, description: 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same' } }]);
  await worker.tick();
  assert.deepEqual(telegramCalls.map((c) => c.method), ['editMessageText']);
  assert.equal(rpcCalls.find((c) => c.name === 'complete_outbox_job')?.params.p_note, 'not_modified');
});

test('бота выгнали из группы: привязка неактивна, задача пропущена', async () => {
  const job = row({ kind: 'teamlist_publish', priority: 10, payload: { group_id: BINDING.group_id, binding_id: BINDING.id } });
  const { worker, rpcCalls, dataCalls } = setup(job);
  script.set('sendMessage', [{ status: 403, body: { ok: false, error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' } }]);
  await worker.tick();
  assert.equal(rpcCalls.find((c) => c.name === 'fail_outbox_job')?.params.p_outcome, 'skipped_no_binding');
  assert.equal(dataCalls.find((c) => c.method === 'deactivateBinding')?.args[0], BINDING.id);
});

test('payload не прошёл схему — dead без обращения к Telegram', async () => {
  const { worker, rpcCalls } = setup(row({ payload: { chat_id: 'drop table', text: 1 } }));
  await worker.tick();
  assert.equal(telegramCalls.length, 0);
  assert.equal(rpcCalls.find((c) => c.name === 'fail_outbox_job')?.params.p_outcome, 'dead');
});

test('подписка организатора истекла — blocked_subscription без отправки (SEC-5)', async () => {
  const { worker, rpcCalls } = setup(row({ tournament_id: BINDING.tournament_id }), { subscription: false });
  await worker.tick();
  assert.equal(telegramCalls.length, 0);
  assert.equal(rpcCalls.find((c) => c.name === 'fail_outbox_job')?.params.p_outcome, 'blocked_subscription');
});

test('миграция группы в супергруппу: привязки переносятся, задача повторяется сразу', async () => {
  const { worker, rpcCalls, dataCalls } = setup(row({}));
  script.set('sendMessage', [{ status: 400, body: { ok: false, error_code: 400, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -1009999 } } }]);
  await worker.tick();
  assert.deepEqual(dataCalls.find((c) => c.method === 'migrateChat')?.args, [-100777, -1009999]);
  const fail = rpcCalls.find((c) => c.name === 'fail_outbox_job');
  assert.equal(fail?.params.p_outcome, 'retry');
  assert.equal(fail?.params.p_delay_ms, 0);
});

test('токен бота не попадает в логи ошибок сети', async () => {
  const { redact } = await import('../../src/lib/app-logger.logger.ts');
  const out = JSON.stringify(redact({ error: new Error('fetch failed https://api.telegram.org/bot123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/sendMessage') }));
  assert.equal(out.includes('AAAAAAAAAAAAAAAA'), false);
});
