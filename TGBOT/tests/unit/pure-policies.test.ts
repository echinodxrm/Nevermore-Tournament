import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand } from '../../src/commands/command.parser.ts';
import { decodeCallback, encodeCallback } from '../../src/commands/callback-data.codec.ts';
import { classifyApiError } from '../../src/telegram/telegram-errors.policy.ts';
import { backoffMs, decideRetry, MAX_BACKOFF_MS } from '../../src/queue/retry.policy.ts';
import { CircuitBreaker } from '../../src/queue/circuit-breaker.policy.ts';
import { TokenBucket } from '../../src/queue/rate-limiter.policy.ts';
import { FloodGuard } from '../../src/security/flood-guard.policy.ts';
import { hashLinkCode, normalizeLinkCode } from '../../src/security/link-code.crypto.ts';
import { escapeHtml, fitLines } from '../../src/telegram/telegram-html.helpers.ts';
import { parseBotEnv } from '../../src/config/env.schema.ts';

const UUID = '6f1c2b0e-8a3d-4c5e-9f10-1234567890ab';

test('команды: адресат, аргументы, чужой бот', () => {
  assert.deepEqual(parseCommand('/teamlist', 'echoproofs_bot'), { name: 'teamlist', args: [] });
  assert.deepEqual(parseCommand('/ID@EchoProofs_Bot 1234567  pass\nErangel', 'echoproofs_bot'), { name: 'id', args: ['1234567', 'pass', 'Erangel'] });
  assert.equal(parseCommand('/teamlist@other_bot', 'echoproofs_bot'), null);
  assert.equal(parseCommand('teamlist', 'echoproofs_bot'), null);
  assert.equal(parseCommand('/teamlistX!', 'echoproofs_bot'), null);
  assert.deepEqual(parseCommand('/link ab​cd-efgh', 'echoproofs_bot'), { name: 'link', args: ['abcd-efgh'] });
});

test('callback_data: только действие и uuid, не длиннее 64 байт', () => {
  const data = encodeCallback('tl_g', UUID);
  assert.ok(Buffer.byteLength(data) <= 64);
  assert.deepEqual(decodeCallback(data), { action: 'tl_g', id: UUID });
  assert.equal(decodeCallback('tl_g:not-a-uuid'), null);
  assert.equal(decodeCallback(`admin:${UUID}`), null);
  assert.equal(decodeCallback(`tl_g:${UUID}:extra`), null);
  assert.equal(decodeCallback(undefined), null);
  assert.throws(() => encodeCallback('tl_t', 'x'));
});

test('ошибки Telegram: 429, правки, удаления, 403, миграция, 5xx', () => {
  assert.deepEqual(classifyApiError(429, { error_code: 429, description: 'Too Many Requests: retry after 7', parameters: { retry_after: 7 } }).kind, 'rate_limited');
  const r = classifyApiError(429, { error_code: 429, description: 'x', parameters: { retry_after: 7 } });
  assert.equal(r.kind === 'rate_limited' && r.retryAfterSec, 7);
  assert.equal(classifyApiError(400, { error_code: 400, description: 'Bad Request: message is not modified: specified new message content' }).kind, 'not_modified');
  assert.equal(classifyApiError(400, { error_code: 400, description: 'Bad Request: message to edit not found' }).kind, 'edit_target_missing');
  assert.equal(classifyApiError(400, { error_code: 400, description: "Bad Request: message can't be deleted for everyone" }).kind, 'delete_target_missing');
  assert.equal(classifyApiError(400, { error_code: 400, description: 'Bad Request: chat not found' }).kind, 'chat_not_found');
  assert.equal(classifyApiError(400, { error_code: 400, description: 'Bad Request: message thread not found' }).kind, 'thread_not_found');
  const mig = classifyApiError(400, { error_code: 400, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -100123 } });
  assert.equal(mig.kind === 'migrated' && mig.migrateToChatId, -100123);
  const f1 = classifyApiError(403, { error_code: 403, description: "Forbidden: bot can't initiate conversation with a user" });
  assert.equal(f1.kind === 'forbidden' && f1.reason, 'not_started');
  const f2 = classifyApiError(403, { error_code: 403, description: 'Forbidden: bot was blocked by the user' });
  assert.equal(f2.kind === 'forbidden' && f2.reason, 'blocked');
  const f3 = classifyApiError(403, { error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' });
  assert.equal(f3.kind === 'forbidden' && f3.reason, 'kicked');
  assert.equal(classifyApiError(502, null).kind, 'server');
  assert.equal(classifyApiError(401, { error_code: 401, description: 'Unauthorized' }).kind, 'unauthorized');
});

test('повторы: 429 строго retry_after и пауза чата; 403 личного чата → needs_start; группа → привязка неактивна', () => {
  const job = { attempts: 1, priority: 50, uncertainAttempts: 0, isPrivateChat: false, operation: 'send' as const };
  const rl = decideRetry({ kind: 'rate_limited', retryAfterSec: 12, status: 429, description: '' }, job);
  assert.equal(rl.outcome, 'retry');
  assert.ok(rl.delayMs >= 12_000 && rl.chatPauseMs === rl.delayMs);
  const dm = decideRetry({ kind: 'forbidden', reason: 'not_started', status: 403, description: '' }, { ...job, isPrivateChat: true });
  assert.equal(dm.outcome, 'needs_start');
  const blocked = decideRetry({ kind: 'forbidden', reason: 'blocked', status: 403, description: '' }, { ...job, isPrivateChat: true });
  assert.equal(blocked.outcome, 'blocked');
  const kicked = decideRetry({ kind: 'forbidden', reason: 'kicked', status: 403, description: 'kicked' }, job);
  assert.equal(kicked.outcome, 'skipped_no_binding');
  assert.ok(kicked.deactivateBinding);
  assert.equal(decideRetry({ kind: 'thread_not_found', status: 400, description: '' }, job).outcome, 'skipped_no_binding');
  assert.equal(decideRetry({ kind: 'bad_request', status: 400, description: 'Bad Request: can\'t parse entities' }, job).outcome, 'dead');
  const mig = decideRetry({ kind: 'migrated', migrateToChatId: -100777, status: 400, description: '' }, job);
  assert.equal(mig.migrateToChatId, -100777);
  assert.equal(mig.delayMs, 0);
});

test('неопределённый исход: новое сообщение — один повтор с пометкой, критичное — всегда, правка — безопасна', () => {
  const timeout = { kind: 'network' as const, uncertain: true, status: null, description: 'timeout' };
  const base = { attempts: 1, priority: 50, uncertainAttempts: 0, isPrivateChat: false, operation: 'send' as const };
  const first = decideRetry(timeout, base);
  assert.equal(first.outcome, 'retry');
  assert.equal(first.possibleDuplicate, true);
  assert.equal(decideRetry(timeout, { ...base, uncertainAttempts: 1 }).outcome, 'dead');
  assert.equal(decideRetry(timeout, { ...base, uncertainAttempts: 3, priority: 100 }).outcome, 'retry');
  const edit = decideRetry(timeout, { ...base, uncertainAttempts: 5, operation: 'edit' });
  assert.equal(edit.outcome, 'retry');
  assert.equal(edit.possibleDuplicate, false);
});

test('экспоненциальная пауза с потолком', () => {
  const zero = () => 0;
  assert.equal(backoffMs(1, zero), 1000);
  assert.equal(backoffMs(3, zero), 4000);
  assert.equal(backoffMs(30, zero), MAX_BACKOFF_MS);
  assert.ok(backoffMs(2, () => 0.999) < 3000);
});

test('размыкатель: открывается после серии ошибок, пробует снова после паузы', () => {
  const b = new CircuitBreaker(3, 10_000);
  assert.equal(b.recordFailure(0), false);
  assert.equal(b.recordFailure(1), false);
  assert.equal(b.recordFailure(2), true);
  assert.equal(b.state(5000), 'open');
  assert.ok(b.waitMs(5000) > 0);
  assert.equal(b.state(10_002), 'half_open');
  b.recordFailure(10_003);
  assert.equal(b.state(10_004), 'open');
  b.recordSuccess();
  assert.equal(b.state(10_005), 'closed');
});

test('глобальный лимит: не больше N в секунду', () => {
  const bucket = new TokenBucket(20, 20, 0);
  let taken = 0;
  for (let i = 0; i < 100; i += 1) if (bucket.tryTake(0) === 0) taken += 1;
  assert.equal(taken, 20);
  assert.ok(bucket.tryTake(0) > 0);
  assert.equal(bucket.tryTake(50), 0, 'через 50 мс появляется один токен');
});

test('флуд: лишние команды игнорируются, злоупотребление — блокировка', () => {
  const guard = new FloodGuard({ userPerMinute: 6, userBurst: 3, chatPerMinute: 100, abuseThreshold: 5, blockMs: 60_000 });
  const results = Array.from({ length: 10 }, () => guard.check(1, -100, 0));
  assert.deepEqual(results.slice(0, 3), ['allow', 'allow', 'allow']);
  assert.equal(results[3], 'ignore');
  assert.equal(results[7], 'blocked');
  assert.equal(guard.check(1, -100, 30_000), 'blocked');
  assert.equal(guard.check(2, -100, 0), 'allow', 'другой пользователь работает');
  assert.equal(guard.check(1, -100, 61_000), 'allow');
});

test('код привязки: тот же хэш, что на сайте', () => {
  const n = normalizeLinkCode('abcd-efgh');
  assert.equal(n, 'ABCDEFGH');
  assert.equal(hashLinkCode(n as string), '7b94455ee1e71f8230187b639adcf7267a925d1ecb28c95b2f8bdb4f0fd1d6f9');
  assert.equal(normalizeLinkCode('ABCD-EFG0'), null, '0 нет в алфавите');
  assert.equal(normalizeLinkCode('short'), null);
});

test('HTML: экранирование и обрезка по строкам', () => {
  assert.equal(escapeHtml('<b>&"x"</b>'), '&lt;b&gt;&amp;"x"&lt;/b&gt;');
  const fit = fitLines(['a'.repeat(10), 'b'.repeat(10), 'c'.repeat(10)], 22);
  assert.equal(fit.text, `${'a'.repeat(10)}\n${'b'.repeat(10)}`);
  assert.equal(fit.dropped, 1);
});

test('окружение: webhook требует секрет и URL, токен проверяется по формату', () => {
  const base = {
    TELEGRAM_BOT_TOKEN: '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    TELEGRAM_BOT_USERNAME: 'echoproofs_bot',
    NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co/',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(30),
    APP_BASE_URL: 'http://localhost:3000',
  };
  const ok = parseBotEnv(base);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.env.NEXT_PUBLIC_SUPABASE_URL, 'https://x.supabase.co');
    assert.equal(ok.env.BOT_CHAT_MIN_INTERVAL_MS, 1100);
  }
  const wh = parseBotEnv({ ...base, BOT_MODE: 'webhook' });
  assert.equal(wh.ok, false);
  if (!wh.ok) assert.ok(wh.issues.some((i) => i.startsWith('TELEGRAM_WEBHOOK_SECRET')));
  const bad = parseBotEnv({ ...base, TELEGRAM_BOT_TOKEN: 'nope' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.issues.every((i) => !i.includes('nope')), 'значения в сообщениях не показываются');
});
