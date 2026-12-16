import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSessionToken,
  hashSessionToken,
  isSessionTokenFormat,
  readBearerToken,
  readSignedSessionCookie,
  signSessionCookie,
} from '../../src/lib/security/session-token.crypto.ts';

const SECRET = 's'.repeat(40);

test('токен: 32 байта base64url, хэш SHA-256 hex', () => {
  const t = generateSessionToken();
  assert.ok(isSessionTokenFormat(t));
  assert.equal(Buffer.from(t, 'base64url').length, 32);
  assert.match(hashSessionToken(t), /^[0-9a-f]{64}$/);
  assert.equal(hashSessionToken(t), hashSessionToken(t));
  assert.notEqual(generateSessionToken(), t);
});

test('cookie: подпись проверяется, подделка отклоняется', () => {
  const t = generateSessionToken();
  const cookie = signSessionCookie(t, SECRET);
  assert.equal(readSignedSessionCookie(cookie, SECRET), t);
  assert.equal(readSignedSessionCookie(cookie, 'x'.repeat(40)), null);
  const other = generateSessionToken();
  assert.equal(readSignedSessionCookie(`${other}.${cookie.split('.')[1]}`, SECRET), null);
  assert.equal(readSignedSessionCookie(`${t}.`, SECRET), null);
  assert.equal(readSignedSessionCookie(t, SECRET), null);
  assert.equal(readSignedSessionCookie(undefined, SECRET), null);
  assert.equal(readSignedSessionCookie('a'.repeat(500), SECRET), null);
});

test('Bearer: только корректный формат', () => {
  const t = generateSessionToken();
  assert.equal(readBearerToken(`Bearer ${t}`), t);
  assert.equal(readBearerToken(`bearer ${t}`), null);
  assert.equal(readBearerToken(`Bearer ${t}x`), null);
  assert.equal(readBearerToken(null), null);
  assert.equal(readBearerToken('Basic abc'), null);
});
