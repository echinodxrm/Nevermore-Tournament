import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyInitData } from '../../src/lib/security/tma-init-data.crypto.ts';

const BOT_TOKEN = '1234567890:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';
const NOW = 1_790_000_000;

/** Независимая сборка initData «как у Telegram» по документации, без кода из модуля. */
function makeInitData(fields: Record<string, string>, token = BOT_TOKEN): string {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  const params = new URLSearchParams({ ...fields, hash });
  return params.toString();
}

const USER = JSON.stringify({ id: 279058397, first_name: 'Влад', username: 'nevermore_cap', language_code: 'ru' });

test('initData: валидная подпись и свежий auth_date', () => {
  const raw = makeInitData({ auth_date: String(NOW - 30), query_id: 'AAHdF6IQAAAAAN0XohDhrOrc', user: USER, start_param: 'tour_cup-a1', signature: 'abc' });
  const r = verifyInitData(raw, { botToken: BOT_TOKEN, maxAgeSeconds: 3600, nowSeconds: NOW });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.data.user.id, 279058397);
    assert.equal(r.data.user.username, 'nevermore_cap');
    assert.equal(r.data.startParam, 'tour_cup-a1');
  }
});

test('initData: подделка данных пользователя ломает подпись', () => {
  const raw = makeInitData({ auth_date: String(NOW), user: USER });
  const forged = raw.replace('279058397', '111111111');
  assert.deepEqual(verifyInitData(forged, { botToken: BOT_TOKEN, maxAgeSeconds: 3600, nowSeconds: NOW }), { ok: false, reason: 'bad_hash' });
});

test('initData: чужой токен бота', () => {
  const raw = makeInitData({ auth_date: String(NOW), user: USER }, '999:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
  assert.deepEqual(verifyInitData(raw, { botToken: BOT_TOKEN, maxAgeSeconds: 3600, nowSeconds: NOW }), { ok: false, reason: 'bad_hash' });
});

test('initData: просроченный и «из будущего»', () => {
  const old = makeInitData({ auth_date: String(NOW - 3601), user: USER });
  assert.deepEqual(verifyInitData(old, { botToken: BOT_TOKEN, maxAgeSeconds: 3600, nowSeconds: NOW }), { ok: false, reason: 'expired' });
  const future = makeInitData({ auth_date: String(NOW + 600), user: USER });
  assert.deepEqual(verifyInitData(future, { botToken: BOT_TOKEN, maxAgeSeconds: 3600, nowSeconds: NOW }), { ok: false, reason: 'from_future' });
});

test('initData: без hash, пустой, дубли ключей, без user', () => {
  const opts = { botToken: BOT_TOKEN, maxAgeSeconds: 3600, nowSeconds: NOW };
  assert.deepEqual(verifyInitData('', opts), { ok: false, reason: 'empty' });
  assert.deepEqual(verifyInitData(`auth_date=${NOW}&user=${encodeURIComponent(USER)}`, opts), { ok: false, reason: 'no_hash' });
  const raw = makeInitData({ auth_date: String(NOW), user: USER });
  assert.deepEqual(verifyInitData(`${raw}&user=x`, opts), { ok: false, reason: 'malformed' });
  const noUser = makeInitData({ auth_date: String(NOW) });
  assert.deepEqual(verifyInitData(noUser, opts), { ok: false, reason: 'no_user' });
  assert.deepEqual(verifyInitData('x'.repeat(5000), opts), { ok: false, reason: 'too_long' });
});

test('initData: недопустимый start_param отбрасывается, вход не ломается', () => {
  const raw = makeInitData({ auth_date: String(NOW), user: USER, start_param: 'bad param!' });
  const r = verifyInitData(raw, { botToken: BOT_TOKEN, maxAgeSeconds: 3600, nowSeconds: NOW });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.data.startParam, null);
});
