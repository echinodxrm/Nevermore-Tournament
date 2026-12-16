import { createHash, randomBytes } from 'node:crypto';

/**
 * Вход зрителя через бота: браузер получает случайный nonce (в httpOnly cookie и в ссылке
 * t.me/<бот>?start=login_<nonce>), в базе хранится только SHA-256. Бот считает тот же хэш
 * (TGBOT/src/security/tg-login.crypto.ts) и подтверждает, кто нажал «Старт».
 */
export const LOGIN_NONCE_COOKIE = 'nm_tglogin';
export const LOGIN_TTL_SECONDS = 10 * 60;
const NONCE = /^[A-Za-z0-9_-]{43}$/;

export function newLoginNonce(): string {
  return randomBytes(32).toString('base64url');
}

export function isLoginNonce(value: string | undefined | null): value is string {
  return !!value && NONCE.test(value);
}

export function hashLoginNonce(nonce: string): string {
  return createHash('sha256').update(`nm-login:${nonce}`, 'utf8').digest('hex');
}

/** Параметр /start: латиница, цифры, _ и -, не длиннее 64 символов (ограничение Telegram). */
export function loginStartParam(nonce: string): string {
  return `login_${nonce}`;
}
