import { test } from 'node:test';
import assert from 'node:assert/strict';
import { participantCode, runDraw, seedHash } from '../../src/features/advent/advent-draw.calculator.ts';
import { createViewerToken, verifyViewerToken } from '../../src/lib/security/viewer-session.crypto.ts';
import { hashLoginNonce, isLoginNonce, loginStartParam, newLoginNonce } from '../../src/lib/security/tg-login.crypto.ts';

const SEED = 'a'.repeat(64);

test('розыгрыш детерминирован и проверяем по seed', () => {
  const entries = [
    { telegramUserId: 11, tickets: 5 },
    { telegramUserId: 22, tickets: 1 },
    { telegramUserId: 33, tickets: 3 },
    { telegramUserId: 44, tickets: 0 },
  ];
  const a = runDraw(SEED, entries, 2);
  const b = runDraw(SEED, [...entries].reverse(), 2);
  assert.deepEqual(a, b);
  assert.equal(a.seedHash, seedHash(SEED));
  assert.equal(a.totalTickets, 9);
  assert.equal(a.participants.length, 3, 'без билетов не участвует');
  assert.equal(a.winners.length, 2);
  assert.notEqual(a.winners[0]?.code, a.winners[1]?.code, 'один человек — один приз');
  assert.ok(!JSON.stringify(a).includes('"11"') && !JSON.stringify(a).includes('telegramUserId'), 'id не раскрываются');
});

test('розыгрыш: победителей не больше участников, вес билетов работает', () => {
  assert.equal(runDraw(SEED, [{ telegramUserId: 1, tickets: 2 }], 5).winners.length, 1);
  let heavy = 0;
  for (let i = 0; i < 200; i += 1) {
    const seed = seedHash(`s${i}`);
    const r = runDraw(seed, [{ telegramUserId: 1, tickets: 99 }, { telegramUserId: 2, tickets: 1 }], 1);
    if (r.winners[0]?.code === participantCode(seed, 1)) heavy += 1;
  }
  assert.ok(heavy > 180, `99 билетов из 100 должны выигрывать почти всегда (${heavy}/200)`);
  assert.throws(() => runDraw('short', [], 1));
});

test('cookie зрителя: подпись, срок, подмена id', () => {
  const t = createViewerToken('secret-1', 123456789, 1000, 60);
  assert.equal(verifyViewerToken('secret-1', t, 1059), 123456789);
  assert.equal(verifyViewerToken('secret-1', t, 1061), null, 'истёк');
  assert.equal(verifyViewerToken('secret-2', t, 1000), null, 'чужой секрет');
  assert.equal(verifyViewerToken('secret-1', t.replace('123456789', '123456780'), 1000), null, 'подмена id');
  assert.equal(verifyViewerToken('secret-1', 'v1.1.2', 0), null);
  assert.equal(verifyViewerToken('secret-1', undefined, 0), null);
});

test('вход через бота: nonce помещается в /start и хэш совпадает с ботом', () => {
  const n = newLoginNonce();
  assert.ok(isLoginNonce(n));
  assert.ok(loginStartParam(n).length <= 64 && /^[A-Za-z0-9_-]+$/.test(loginStartParam(n)));
  // Тот же вектор проверяет тест бота: хэши сайта и бота обязаны совпадать
  assert.equal(hashLoginNonce('abc'), 'f6e80da58bbee31c0bf9203a83d1e365f7251b3de8bd3b66deacd41dda170ed7');
  assert.match(hashLoginNonce(n), /^[0-9a-f]{64}$/);
  assert.equal(isLoginNonce('short'), false);
});
