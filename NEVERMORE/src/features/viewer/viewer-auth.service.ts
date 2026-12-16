import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { getServerEnv } from '@/config/env.config';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { TokenBucketLimiter } from '@/lib/security/rate-limit.memory';
import { hashLoginNonce, isLoginNonce, LOGIN_NONCE_COOKIE, LOGIN_TTL_SECONDS, loginStartParam, newLoginNonce } from '@/lib/security/tg-login.crypto';
import { createViewerToken, VIEWER_COOKIE, VIEWER_TTL_SECONDS, verifyViewerToken } from '@/lib/security/viewer-session.crypto';

/**
 * Вход зрителя через бота (адвент, позже — прогнозы, подписки на команды). Пароля нет:
 * личность подтверждает сам Telegram — человек нажимает «Старт» по ссылке с одноразовым кодом.
 * Это отдельная от панели «сессия»: прав в панели она не даёт.
 */
export type Viewer = { telegramUserId: number; name: string | null; username: string | null };

const startLimiter = new TokenBucketLimiter({ capacity: 5, refillPerSecond: 1 / 60 });

function secure(): boolean {
  return getServerEnv().APP_BASE_URL.startsWith('https://');
}

export async function startViewerLogin(ip: string): Promise<{ link: string; expiresInSec: number }> {
  if (!startLimiter.take(`login:${ip}`)) throw new AppError('rate_limited', 'Слишком много попыток входа. Подождите минуту');
  const nonce = newLoginNonce();
  unwrap(
    await getDb()
      .from('tg_login_requests')
      .insert({ nonce_hash: hashLoginNonce(nonce), expires_at: new Date(Date.now() + LOGIN_TTL_SECONDS * 1000).toISOString() }),
    'viewer.login_start',
  );
  cookies().set(LOGIN_NONCE_COOKIE, nonce, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: LOGIN_TTL_SECONDS });
  return { link: `https://t.me/${getServerEnv().TELEGRAM_BOT_USERNAME}?start=${loginStartParam(nonce)}`, expiresInSec: LOGIN_TTL_SECONDS };
}

/** Проверка, подтвердил ли бот вход. true — вход выполнен, cookie зрителя выставлена. */
export async function pollViewerLogin(): Promise<'done' | 'waiting' | 'expired'> {
  const nonce = cookies().get(LOGIN_NONCE_COOKIE)?.value;
  if (!isLoginNonce(nonce)) return 'expired';
  const tg = unwrapMaybe(await getDb().rpc('consume_tg_login', { p_nonce_hash: hashLoginNonce(nonce) }), 'viewer.login_consume') as number | null;
  if (!tg) {
    const { data } = await getDb().from('tg_login_requests').select('expires_at').eq('nonce_hash', hashLoginNonce(nonce)).maybeSingle();
    const alive = data && new Date((data as { expires_at: string }).expires_at).getTime() > Date.now();
    return alive ? 'waiting' : 'expired';
  }
  const now = Math.floor(Date.now() / 1000);
  cookies().set(VIEWER_COOKIE, createViewerToken(getServerEnv().SESSION_SECRET, Number(tg), now), {
    httpOnly: true,
    secure: secure(),
    sameSite: 'lax',
    path: '/',
    maxAge: VIEWER_TTL_SECONDS,
  });
  cookies().set(LOGIN_NONCE_COOKIE, '', { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: 0 });
  return 'done';
}

export function viewerLogout(): void {
  cookies().set(VIEWER_COOKIE, '', { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: 0 });
}

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const id = verifyViewerToken(getServerEnv().SESSION_SECRET, cookies().get(VIEWER_COOKIE)?.value, Math.floor(Date.now() / 1000));
  if (!id) return null;
  const row = unwrapMaybe(
    await getDb().from('tg_users').select('first_name, last_username').eq('telegram_user_id', id).maybeSingle(),
    'viewer.profile',
  ) as { first_name: string | null; last_username: string | null } | null;
  return { telegramUserId: id, name: row?.first_name ?? null, username: row?.last_username ?? null };
});
