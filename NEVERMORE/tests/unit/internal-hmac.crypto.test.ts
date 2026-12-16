import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateInternalNonce, signInternalRequest, verifyInternalSignature } from '../../src/lib/security/internal-hmac.crypto.ts';

const SECRET = 'i'.repeat(48);
const NOW = 1_790_000_000;

function signed(overrides: Partial<{ body: string; path: string; ts: number; secret: string }> = {}) {
  const nonce = generateInternalNonce();
  const ts = overrides.ts ?? NOW;
  const sig = signInternalRequest({ method: 'POST', path: overrides.path ?? '/api/internal/ping', timestamp: ts, nonce, body: overrides.body ?? '{"a":1}' }, overrides.secret ?? SECRET);
  return { nonce, ts, sig };
}

function verify(s: { nonce: string; ts: number; sig: string }, body = '{"a":1}', path = '/api/internal/ping', now = NOW) {
  return verifyInternalSignature({
    method: 'POST',
    path,
    body,
    headers: { timestamp: String(s.ts), nonce: s.nonce, signature: s.sig },
    secret: SECRET,
    nowSeconds: now,
  });
}

test('HMAC: корректная подпись принимается', () => {
  const s = signed();
  const r = verify(s);
  assert.equal(r.ok, true);
});

test('HMAC: изменённое тело, путь или чужой секрет отклоняются', () => {
  assert.deepEqual(verify(signed(), '{"a":2}'), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(verify(signed(), '{"a":1}', '/api/internal/other'), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(verify(signed({ secret: 'z'.repeat(48) })), { ok: false, reason: 'bad_signature' });
});

test('HMAC: окно времени 60 секунд', () => {
  assert.equal(verify(signed({ ts: NOW - 60 })).ok, true);
  assert.deepEqual(verify(signed({ ts: NOW - 61 })), { ok: false, reason: 'stale' });
  assert.deepEqual(verify(signed({ ts: NOW + 61 })), { ok: false, reason: 'stale' });
});

test('HMAC: нет заголовков или неверный формат', () => {
  const r = verifyInternalSignature({ method: 'POST', path: '/x', body: '', headers: { timestamp: null, nonce: 'n', signature: 's' }, secret: SECRET });
  assert.deepEqual(r, { ok: false, reason: 'missing_headers' });
  const s = signed();
  assert.deepEqual(verify({ ...s, sig: s.sig.toUpperCase() }), { ok: false, reason: 'bad_format' });
  assert.deepEqual(verify({ ...s, nonce: 'short' }), { ok: false, reason: 'bad_format' });
});
