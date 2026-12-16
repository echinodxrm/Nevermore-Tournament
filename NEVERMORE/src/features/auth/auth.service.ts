import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { getServerEnv } from '@/config/env.config';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { hashPassword, verifyPassword } from '@/lib/security/password.crypto';
import {
  generateSessionToken,
  hashSessionToken,
  readSignedSessionCookie,
  signSessionCookie,
} from '@/lib/security/session-token.crypto';
import { writeAudit } from '@/features/audit/audit.service';
import type { ActiveSessionInfo, AppUserRow, SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

export const SESSION_COOKIE = 'nm_session';
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

const USER_COLUMNS = 'id, username, password_hash, role, display_name, is_active, subscription_expires_at, session_version';

type SessionJoinRow = {
  id: string;
  user_id: string;
  session_version: number;
  expires_at: string;
  revoked_at: string | null;
  last_seen_at: string;
  app_users: Omit<AppUserRow, 'password_hash'> | null;
};

function cookieIsSecure(): boolean {
  return getServerEnv().APP_BASE_URL.startsWith('https://');
}

function toSessionUser(user: Omit<AppUserRow, 'password_hash'>, sessionId: string): SessionUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    isActive: user.is_active,
    subscriptionExpiresAt: user.subscription_expires_at,
    sessionId,
    authMethod: 'password',
  };
}

/** Создать сессию в БД и выставить cookie (SEC-2). */
export async function startSession(user: Pick<AppUserRow, 'id' | 'session_version'>, meta: RequestMeta): Promise<void> {
  const env = getServerEnv();
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600 * 1000);
  unwrap(
    await getDb().from('app_sessions').insert({
      user_id: user.id,
      token_hash: hashSessionToken(token),
      session_version: user.session_version,
      expires_at: expiresAt.toISOString(),
      user_agent: meta.userAgent,
      ip: meta.ip,
    }),
    'auth.start_session',
  );
  cookies().set(SESSION_COOKIE, signSessionCookie(token, env.SESSION_SECRET), {
    httpOnly: true,
    secure: cookieIsSecure(),
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

function clearCookie(): void {
  cookies().set(SESSION_COOKIE, '', { httpOnly: true, secure: cookieIsSecure(), sameSite: 'lax', path: '/', maxAge: 0 });
}

/**
 * Текущий пользователь по cookie. Проверяются: подпись cookie, хэш токена в БД, срок, отзыв,
 * активность аккаунта и совпадение session_version (смена пароля разлогинивает все устройства).
 * Кэшируется на время одного запроса.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const env = getServerEnv();
  const token = readSignedSessionCookie(cookies().get(SESSION_COOKIE)?.value, env.SESSION_SECRET);
  if (!token) return null;

  const row = unwrapMaybe(
    await getDb()
      .from('app_sessions')
      .select(`id, user_id, session_version, expires_at, revoked_at, last_seen_at, app_users(${USER_COLUMNS.replace('password_hash, ', '')})`)
      .eq('token_hash', hashSessionToken(token))
      .maybeSingle(),
    'auth.current_user',
  ) as SessionJoinRow | null;

  if (!row || !row.app_users) return null;
  if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) return null;
  if (!row.app_users.is_active || row.app_users.session_version !== row.session_version) return null;

  if (Date.now() - new Date(row.last_seen_at).getTime() > TOUCH_INTERVAL_MS) {
    const { error } = await getDb().from('app_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', row.id);
    if (error) logger.warn('auth.touch_failed', { code: error.code });
  }
  return toSessionUser(row.app_users, row.id);
});

export type LoginOutcome =
  | { ok: true; user: SessionUser }
  | { ok: false; reason: 'invalid' | 'inactive' | 'locked'; retryAfterSeconds?: number };

/** SEC-3. Вход: лимит попыток по (логин, IP), одинаковый ответ на «нет пользователя» и «неверный пароль». */
export async function login(username: string, password: string, meta: RequestMeta): Promise<LoginOutcome> {
  const db = getDb();
  const key = username.trim().toLowerCase();

  const lockSeconds = unwrap(await db.rpc('login_lock_status', { p_username: key, p_ip: meta.ip }), 'auth.lock_status') as number;
  if (lockSeconds > 0) return { ok: false, reason: 'locked', retryAfterSeconds: lockSeconds };

  // Логины хранятся в нижнем регистре (CHECK в БД), поэтому достаточно точного сравнения
  const user = /^[a-z0-9_.-]{3,32}$/.test(key)
    ? (unwrapMaybe(await db.from('app_users').select(USER_COLUMNS).eq('username', key).maybeSingle(), 'auth.find_user') as AppUserRow | null)
    : null;

  const passwordOk = await verifyPassword(password, user?.password_hash ?? null);
  if (!user || !passwordOk) {
    const retry = unwrap(
      await db.rpc('register_login_attempt', { p_username: key, p_ip: meta.ip, p_success: false }),
      'auth.register_failure',
    ) as number;
    await writeAudit({
      actorUserId: user?.id ?? null,
      actorRole: user?.role ?? null,
      action: 'auth.login_failed',
      objectType: 'app_user',
      objectId: user?.id ?? null,
      after: { username: key },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return retry > 0 ? { ok: false, reason: 'locked', retryAfterSeconds: retry } : { ok: false, reason: 'invalid' };
  }

  unwrap(await db.rpc('register_login_attempt', { p_username: key, p_ip: meta.ip, p_success: true }), 'auth.register_success');
  if (!user.is_active) return { ok: false, reason: 'inactive' };

  await startSession(user, meta);
  unwrap(await db.from('app_users').update({ last_login_at: new Date().toISOString() }).eq('id', user.id), 'auth.last_login');
  // Уборка просроченных сессий и кодов: вход — редкое событие, удобная точка
  const cleanup = await db.rpc('cleanup_expired_auth');
  if (cleanup.error) logger.warn('auth.cleanup_failed', { code: cleanup.error.code });
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.login',
    objectType: 'app_user',
    objectId: user.id,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { ok: true, user: toSessionUser(user, '') };
}

export async function logout(meta: RequestMeta): Promise<void> {
  const user = await getCurrentUser();
  if (user) {
    unwrap(
      await getDb().from('app_sessions').update({ revoked_at: new Date().toISOString() }).eq('id', user.sessionId),
      'auth.logout',
    );
    await writeAudit({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'auth.logout',
      objectType: 'app_user',
      objectId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }
  clearCookie();
}

/**
 * Увеличить session_version и отозвать все сессии пользователя: используется при смене пароля
 * и отключении аккаунта (SEC-2). Возвращает новую версию.
 */
export async function revokeAllSessions(userId: string): Promise<number> {
  // Атомарно в БД: session_version + 1 и отзыв всех сессий одной транзакцией
  return unwrap(await getDb().rpc('revoke_user_sessions', { p_user_id: userId }), 'auth.revoke_all') as number;
}

export async function changeOwnPassword(
  user: SessionUser,
  currentPassword: string,
  newPassword: string,
  meta: RequestMeta,
): Promise<void> {
  const db = getDb();
  const row = unwrap(await db.from('app_users').select(USER_COLUMNS).eq('id', user.id).single(), 'auth.read_user') as AppUserRow;
  if (!(await verifyPassword(currentPassword, row.password_hash))) {
    throw new AppError('validation', 'Текущий пароль указан неверно', { currentPassword: 'Неверный пароль' });
  }
  const passwordHash = await hashPassword(newPassword);
  unwrap(await db.from('app_users').update({ password_hash: passwordHash }).eq('id', user.id), 'auth.update_password');
  const version = await revokeAllSessions(user.id);
  await startSession({ id: user.id, session_version: version }, meta);
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.password_changed',
    objectType: 'app_user',
    objectId: user.id,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function listActiveSessions(user: SessionUser): Promise<ActiveSessionInfo[]> {
  const rows = unwrap(
    await getDb()
      .from('app_sessions')
      .select('id, user_agent, ip, created_at, last_seen_at, session_version')
      .eq('user_id', user.id)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('last_seen_at', { ascending: false })
      .limit(50),
    'auth.list_sessions',
  ) as Array<{ id: string; user_agent: string | null; ip: string | null; created_at: string; last_seen_at: string }>;
  return rows.map((r) => ({
    id: r.id,
    userAgent: r.user_agent,
    ip: r.ip,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
    isCurrent: r.id === user.sessionId,
  }));
}

/** Отозвать одну сессию. Проверка владельца сессии обязательна (IDOR). */
export async function revokeSession(user: SessionUser, sessionId: string, meta: RequestMeta): Promise<void> {
  const updated = unwrap(
    await getDb()
      .from('app_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', sessionId)
      .eq('user_id', user.id)
      .is('revoked_at', null)
      .select('id'),
    'auth.revoke_session',
  ) as Array<{ id: string }>;
  if (updated.length === 0) throw new AppError('not_found', 'Сессия не найдена или уже завершена');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.session_revoked',
    objectType: 'app_session',
    objectId: sessionId,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function revokeOtherSessions(user: SessionUser, meta: RequestMeta): Promise<number> {
  const updated = unwrap(
    await getDb()
      .from('app_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .neq('id', user.sessionId)
      .is('revoked_at', null)
      .select('id'),
    'auth.revoke_others',
  ) as Array<{ id: string }>;
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'auth.sessions_revoked_others',
    objectType: 'app_user',
    objectId: user.id,
    after: { count: updated.length },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return updated.length;
}
