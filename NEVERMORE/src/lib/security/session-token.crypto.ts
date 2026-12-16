import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * SEC-2 / SEC-22. Токены сессий: 32 случайных байта. В БД хранится только SHA-256 (hex).
 * Значение cookie подписывается HMAC-SHA256 ключом SESSION_SECRET: `<token>.<signature>`.
 */
export const SESSION_TOKEN_BYTES = 32;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const SIGNATURE_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function isSessionTokenFormat(token: string): boolean {
  return TOKEN_FORMAT.test(token);
}

function sign(token: string, secret: string): string {
  return createHmac('sha256', secret).update(`session:${token}`, 'utf8').digest('base64url');
}

export function signSessionCookie(token: string, secret: string): string {
  return `${token}.${sign(token, secret)}`;
}

/** Возвращает исходный токен, если подпись верна, иначе null. */
export function readSignedSessionCookie(value: string | undefined | null, secret: string): string | null {
  if (!value || value.length > 200) return null;
  const dot = value.indexOf('.');
  if (dot <= 0) return null;
  const token = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (!TOKEN_FORMAT.test(token) || !SIGNATURE_FORMAT.test(signature)) return null;
  const expected = Buffer.from(sign(token, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return token;
}

/** Извлекает Bearer-токен из заголовка Authorization (Mini App, SEC-22). */
export function readBearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header.trim());
  return match ? match[1] ?? null : null;
}
