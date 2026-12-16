import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, isPasswordHashFormat, verifyPassword, PASSWORD_MIN_LENGTH } from '../../src/lib/security/password.crypto.ts';

test('hashPassword: формат salt:hash (hex), соль случайная', async () => {
  const a = await hashPassword('correct horse battery');
  const b = await hashPassword('correct horse battery');
  assert.ok(isPasswordHashFormat(a));
  assert.match(a, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
  assert.notEqual(a, b);
});

test('verifyPassword: верный и неверный пароль', async () => {
  const stored = await hashPassword('Nevermore-2026!');
  assert.equal(await verifyPassword('Nevermore-2026!', stored), true);
  assert.equal(await verifyPassword('nevermore-2026!', stored), false);
  assert.equal(await verifyPassword('', stored), false);
});

test('verifyPassword: нет пользователя или битый хэш — всегда false', async () => {
  assert.equal(await verifyPassword('anything-long', null), false);
  assert.equal(await verifyPassword('anything-long', 'garbage'), false);
  assert.equal(await verifyPassword('0'.repeat(10), `${'0'.repeat(32)}:${'0'.repeat(128)}`), false);
});

test('hashPassword: минимальная длина 10 символов', async () => {
  await assert.rejects(() => hashPassword('x'.repeat(PASSWORD_MIN_LENGTH - 1)), RangeError);
  assert.ok(isPasswordHashFormat(await hashPassword('x'.repeat(PASSWORD_MIN_LENGTH))));
});

test('Unicode нормализуется (NFKC): составной и готовый символ дают один пароль', async () => {
  const stored = await hashPassword('пароль-йод-длинный');
  assert.equal(await verifyPassword('пароль-йод-длинный', stored), true);
});
