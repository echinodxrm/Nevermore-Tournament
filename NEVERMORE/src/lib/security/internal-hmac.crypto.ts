import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * SEC-7. Подпись запросов внутреннего API между сайтом и ботом.
 * signature = HMAC-SHA256(secret, METHOD \n PATH \n TIMESTAMP \n NONCE \n SHA256(body))
 * Окно времени 60 секунд, повтор nonce отсекается в БД (register_internal_nonce).
 */
export const INTERNAL_HEADER_TIMESTAMP = 'x-nm-timestamp';
export const INTERNAL_HEADER_NONCE = 'x-nm-nonce';
export const INTERNAL_HEADER_SIGNATURE = 'x-nm-signature';
export const INTERNAL_MAX_SKEW_SECONDS = 60;

const NONCE_FORMAT = /^[A-Za-z0-9_-]{16,64}$/;
const SIGNATURE_FORMAT = /^[0-9a-f]{64}$/;

export type InternalSignatureInput = {
  method: string;
  path: string;
  timestamp: number;
  nonce: string;
  body: string;
};

export function buildInternalStringToSign(input: InternalSignatureInput): string {
  const bodyHash = createHash('sha256').update(input.body, 'utf8').digest('hex');
  return [input.method.toUpperCase(), input.path, String(input.timestamp), input.nonce, bodyHash].join('\n');
}

export function signInternalRequest(input: InternalSignatureInput, secret: string): string {
  return createHmac('sha256', secret).update(buildInternalStringToSign(input), 'utf8').digest('hex');
}

export function generateInternalNonce(): string {
  return randomBytes(18).toString('base64url');
}

export type InternalVerifyResult =
  | { ok: true; nonce: string }
  | { ok: false; reason: 'missing_headers' | 'bad_format' | 'stale' | 'bad_signature' };

export function verifyInternalSignature(params: {
  method: string;
  path: string;
  body: string;
  headers: { timestamp: string | null; nonce: string | null; signature: string | null };
  secret: string;
  nowSeconds?: number;
}): InternalVerifyResult {
  const { timestamp, nonce, signature } = params.headers;
  if (!timestamp || !nonce || !signature) return { ok: false, reason: 'missing_headers' };
  if (!/^\d{9,11}$/.test(timestamp) || !NONCE_FORMAT.test(nonce) || !SIGNATURE_FORMAT.test(signature)) {
    return { ok: false, reason: 'bad_format' };
  }
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ts = Number(timestamp);
  if (Math.abs(now - ts) > INTERNAL_MAX_SKEW_SECONDS) return { ok: false, reason: 'stale' };
  const expected = Buffer.from(
    signInternalRequest({ method: params.method, path: params.path, timestamp: ts, nonce, body: params.body }, params.secret),
    'hex',
  );
  const actual = Buffer.from(signature, 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: 'bad_signature' };
  return { ok: true, nonce };
}
