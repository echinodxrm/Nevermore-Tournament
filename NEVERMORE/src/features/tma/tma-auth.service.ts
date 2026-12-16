import 'server-only';
import { getServerEnv } from '@/config/env.config';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { verifyInitData, type VerifiedTelegramUser } from '@/lib/security/tma-init-data.crypto';
import { generateSessionToken, hashSessionToken, readBearerToken } from '@/lib/security/session-token.crypto';
import type { SessionUser } from '@/features/auth/auth.types';
import type { AppRole } from '@/features/roles/permissions.policy';
import type { RequestMeta } from '@/lib/request-context.server';

export type TmaPanelAccess = { userId: string; username: string; role: AppRole };

export type TmaPrincipal = {
  sessionId: string;
  telegramUserId: number;
  panel: (TmaPanelAccess & { displayName: string | null; subscriptionExpiresAt: string | null }) | null;
};

type LinkedUserRow = {
  user_id: string;
  app_users: {
    id: string;
    username: string;
    role: AppRole;
    is_active: boolean;
    display_name: string | null;
    subscription_expires_at: string | null;
  } | null;
};

async function findLinkedPanelUser(telegramUserId: number): Promise<TmaPrincipal['panel']> {
  const row = unwrapMaybe(
    await getDb()
      .from('tg_organizers')
      .select('user_id, app_users(id, username, role, is_active, display_name, subscription_expires_at)')
      .eq('telegram_user_id', telegramUserId)
      .maybeSingle(),
    'tma.linked_user',
  ) as LinkedUserRow | null;
  if (!row?.app_users || !row.app_users.is_active) return null;
  return {
    userId: row.app_users.id,
    username: row.app_users.username,
    role: row.app_users.role,
    displayName: row.app_users.display_name,
    subscriptionExpiresAt: row.app_users.subscription_expires_at,
  };
}

/**
 * SEC-21/22. Обмен проверенного initData на короткоживущий токен Mini App.
 * Продление — только повторной проверкой свежего initData (повторный вызов).
 */
export async function createTmaSession(
  initData: string,
  meta: RequestMeta,
): Promise<{ token: string; expiresAt: string; user: VerifiedTelegramUser; startParam: string | null; panel: TmaPanelAccess | null }> {
  const env = getServerEnv();
  const verified = verifyInitData(initData, { botToken: env.TELEGRAM_BOT_TOKEN, maxAgeSeconds: env.TMA_INITDATA_MAX_AGE_SECONDS });
  if (!verified.ok) {
    logger.info('tma.init_data_rejected', { reason: verified.reason, ip: meta.ip });
    throw new AppError('unauthorized', verified.reason === 'expired' ? 'Сессия Telegram устарела, откройте приложение заново' : 'Не удалось подтвердить вход через Telegram');
  }
  const { user, startParam } = verified.data;
  const db = getDb();
  unwrap(
    await db.from('tg_users').upsert(
      {
        telegram_user_id: user.id,
        last_username: user.username,
        first_name: user.firstName.slice(0, 128),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'telegram_user_id' },
    ),
    'tma.upsert_tg_user',
  );

  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + env.TMA_SESSION_TTL_SECONDS * 1000).toISOString();
  unwrap(
    await db.from('tma_sessions').insert({
      telegram_user_id: user.id,
      token_hash: hashSessionToken(token),
      expires_at: expiresAt,
      user_agent: meta.userAgent,
    }),
    'tma.insert_session',
  );
  const panel = await findLinkedPanelUser(user.id);
  return {
    token,
    expiresAt,
    user,
    startParam,
    panel: panel ? { userId: panel.userId, username: panel.username, role: panel.role } : null,
  };
}

/** Проверка Bearer-токена Mini App. Данные с клиента (initDataUnsafe) здесь не используются. */
export async function resolveTmaPrincipal(authorization: string | null): Promise<TmaPrincipal | null> {
  const token = readBearerToken(authorization);
  if (!token) return null;
  const row = unwrapMaybe(
    await getDb()
      .from('tma_sessions')
      .select('id, telegram_user_id, expires_at, revoked_at')
      .eq('token_hash', hashSessionToken(token))
      .maybeSingle(),
    'tma.resolve',
  ) as { id: string; telegram_user_id: number; expires_at: string; revoked_at: string | null } | null;
  if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) return null;
  return { sessionId: row.id, telegramUserId: row.telegram_user_id, panel: await findLinkedPanelUser(row.telegram_user_id) };
}

export async function revokeTmaSession(principal: TmaPrincipal): Promise<void> {
  unwrap(
    await getDb().from('tma_sessions').update({ revoked_at: new Date().toISOString() }).eq('id', principal.sessionId),
    'tma.revoke',
  );
}

/** Пользователь панели из Mini App: те же сервисы и проверки прав, другой способ входа. */
export function tmaPanelUser(principal: TmaPrincipal): SessionUser | null {
  if (!principal.panel) return null;
  return {
    id: principal.panel.userId,
    username: principal.panel.username,
    displayName: principal.panel.displayName,
    role: principal.panel.role,
    isActive: true,
    subscriptionExpiresAt: principal.panel.subscriptionExpiresAt,
    sessionId: principal.sessionId,
    authMethod: 'tma',
  };
}
