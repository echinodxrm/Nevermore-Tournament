import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Cookie зрителя, вошедшего через бота (адвент, позже — прогнозы и подписки на команды).
 * Это не сессия панели: прав в панели не даёт. Формат v1.<telegram_id>.<exp>.<подпись>,
 * HMAC-SHA256 на SESSION_SECRET с отдельной меткой назначения.
 */
export const VIEWER_COOKIE = 'nm_viewer';
export const VIEWER_TTL_SECONDS = 30 * 86_400;

function sign(secret: string, body: string): string {
  return createHmac('sha256', secret).update(`viewer:${body}`).digest('base64url');
}

export function createViewerToken(secret: string, telegramUserId: number, nowSec: number, ttlSec = VIEWER_TTL_SECONDS): string {
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) throw new Error('bad telegram id');
  const body = `v1.${telegramUserId}.${nowSec + ttlSec}`;
  return `${body}.${sign(secret, body)}`;
}

export function verifyViewerToken(secret: string, token: string | undefined | null, nowSec: number): number | null {
  if (!token || token.length > 200) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  const [, idRaw, expRaw, sig] = parts as [string, string, string, string];
  if (!/^\d{1,16}$/.test(idRaw) || !/^\d{1,12}$/.test(expRaw)) return null;
  const expected = Buffer.from(sign(secret, `v1.${idRaw}.${expRaw}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(expRaw) < nowSec) return null;
  const id = Number(idRaw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
