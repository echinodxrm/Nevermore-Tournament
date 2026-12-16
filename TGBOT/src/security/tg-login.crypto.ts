import { createHash } from 'node:crypto';

/**
 * Вход на сайт через бота: /start login_<nonce>. Хэш обязан совпадать с сайтом
 * (NEVERMORE/src/lib/security/tg-login.crypto.ts); тестовый вектор общий.
 */
const NONCE = /^[A-Za-z0-9_-]{43}$/;

export function loginNonceFromStart(arg: string | undefined): string | null {
  if (!arg || !arg.startsWith('login_')) return null;
  const nonce = arg.slice('login_'.length);
  return NONCE.test(nonce) ? nonce : null;
}

export function hashLoginNonce(nonce: string): string {
  return createHash('sha256').update(`nm-login:${nonce}`, 'utf8').digest('hex');
}
