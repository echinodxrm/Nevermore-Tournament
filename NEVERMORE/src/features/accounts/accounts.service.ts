import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { hashPassword } from '@/lib/security/password.crypto';
import { revokeAllSessions } from '@/features/auth/auth.service';
import { writeAudit } from '@/features/audit/audit.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { AppRole } from '@/features/roles/permissions.policy';
import type { RequestMeta } from '@/lib/request-context.server';

export type AccountListItem = {
  id: string;
  username: string;
  displayName: string | null;
  role: AppRole;
  isActive: boolean;
  subscriptionExpiresAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  telegramLinked: boolean;
  ocrMonthlyLimit: number;
};

type AccountRow = {
  id: string;
  username: string;
  display_name: string | null;
  role: AppRole;
  is_active: boolean;
  subscription_expires_at: string | null;
  last_login_at: string | null;
  created_at: string;
  tg_organizers: Array<{ telegram_user_id: number }> | { telegram_user_id: number } | null;
  ocr_monthly_limit: number;
};

const MSK_END_OF_DAY = 'T23:59:59+03:00';

export async function listAccounts(): Promise<AccountListItem[]> {
  const rows = unwrap(
    await getDb()
      .from('app_users')
      .select('id, username, display_name, role, is_active, subscription_expires_at, last_login_at, created_at, ocr_monthly_limit, tg_organizers(telegram_user_id)')
      .order('created_at', { ascending: true })
      .limit(500),
    'accounts.list',
  ) as AccountRow[];
  return rows.map((r) => ({
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    role: r.role,
    isActive: r.is_active,
    subscriptionExpiresAt: r.subscription_expires_at,
    lastLoginAt: r.last_login_at,
    createdAt: r.created_at,
    telegramLinked: Array.isArray(r.tg_organizers) ? r.tg_organizers.length > 0 : r.tg_organizers !== null,
    ocrMonthlyLimit: r.ocr_monthly_limit,
  }));
}

async function loadTarget(userId: string): Promise<{ id: string; username: string; role: AppRole; is_active: boolean; subscription_expires_at: string | null }> {
  const row = unwrapMaybe(
    await getDb().from('app_users').select('id, username, role, is_active, subscription_expires_at').eq('id', userId).maybeSingle(),
    'accounts.load',
  ) as { id: string; username: string; role: AppRole; is_active: boolean; subscription_expires_at: string | null } | null;
  if (!row) throw new AppError('not_found', 'Аккаунт не найден');
  return row;
}

export async function createAccount(
  actor: SessionUser,
  input: { username: string; password: string; role: 'organizer' | 'judge' | 'manager' | 'assistant'; displayName: string | null; subscriptionDays: number },
  meta: RequestMeta,
): Promise<string> {
  const expires =
    input.role === 'organizer' && input.subscriptionDays > 0
      ? new Date(Date.now() + input.subscriptionDays * 86400 * 1000).toISOString()
      : null;
  const created = unwrap(
    await getDb()
      .from('app_users')
      .insert({
        username: input.username,
        password_hash: await hashPassword(input.password),
        role: input.role,
        display_name: input.displayName,
        subscription_expires_at: expires,
        created_by: actor.id,
      })
      .select('id')
      .single(),
    'accounts.create',
  ) as { id: string };
  await writeAudit({
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'account.created',
    objectType: 'app_user',
    objectId: created.id,
    after: { username: input.username, role: input.role, subscription_expires_at: expires },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return created.id;
}

export async function setAccountActive(actor: SessionUser, userId: string, active: boolean, meta: RequestMeta): Promise<void> {
  if (userId === actor.id) throw new AppError('validation', 'Нельзя отключить собственный аккаунт');
  const target = await loadTarget(userId);
  if (target.role === 'owner') throw new AppError('forbidden', 'Аккаунт владельца управляется только скриптом');
  unwrap(await getDb().from('app_users').update({ is_active: active }).eq('id', userId), 'accounts.set_active');
  if (!active) await revokeAllSessions(userId);
  await writeAudit({
    actorUserId: actor.id,
    actorRole: actor.role,
    action: active ? 'account.enabled' : 'account.disabled',
    objectType: 'app_user',
    objectId: userId,
    before: { is_active: target.is_active },
    after: { is_active: active },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export function computeSubscriptionExpiry(
  current: string | null,
  change: { mode: 'extend' | 'set' | 'clear'; days?: number; date?: string },
  now: Date = new Date(),
): string | null {
  if (change.mode === 'clear') return null;
  if (change.mode === 'set') {
    if (!change.date) throw new AppError('validation', 'Укажите дату окончания', { date: 'Укажите дату' });
    const d = new Date(`${change.date}${MSK_END_OF_DAY}`);
    if (Number.isNaN(d.getTime())) throw new AppError('validation', 'Неверная дата', { date: 'Неверная дата' });
    return d.toISOString();
  }
  if (!change.days) throw new AppError('validation', 'Укажите число дней', { days: 'Укажите число дней' });
  const base = current && new Date(current).getTime() > now.getTime() ? new Date(current) : now;
  return new Date(base.getTime() + change.days * 86400 * 1000).toISOString();
}

export async function setSubscription(
  actor: SessionUser,
  userId: string,
  change: { mode: 'extend' | 'set' | 'clear'; days?: number; date?: string },
  meta: RequestMeta,
): Promise<string | null> {
  const target = await loadTarget(userId);
  if (target.role !== 'organizer') throw new AppError('validation', 'Подписка задаётся только организаторам');
  const next = computeSubscriptionExpiry(target.subscription_expires_at, change);
  unwrap(await getDb().from('app_users').update({ subscription_expires_at: next }).eq('id', userId), 'accounts.subscription');
  await writeAudit({
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'account.subscription_changed',
    objectType: 'app_user',
    objectId: userId,
    before: { subscription_expires_at: target.subscription_expires_at },
    after: { subscription_expires_at: next },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return next;
}

/** Лимит распознаваний скриншотов в месяц (платная опция, Р31); 0 — выключено. */
export async function setOcrLimit(actor: SessionUser, userId: string, limit: number, meta: RequestMeta): Promise<void> {
  const target = await loadTarget(userId);
  if (target.role !== 'organizer') throw new AppError('validation', 'Лимит задаётся только организаторам');
  unwrap(await getDb().from('app_users').update({ ocr_monthly_limit: limit }).eq('id', userId), 'accounts.ocr_limit');
  await writeAudit({
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'account.ocr_limit_changed',
    objectType: 'app_user',
    objectId: userId,
    after: { ocr_monthly_limit: limit },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function resetAccountPassword(actor: SessionUser, userId: string, password: string, meta: RequestMeta): Promise<void> {
  if (userId === actor.id) throw new AppError('validation', 'Свой пароль меняется в профиле');
  const target = await loadTarget(userId);
  if (target.role === 'owner') throw new AppError('forbidden', 'Пароль владельца меняется только им самим');
  unwrap(
    await getDb().from('app_users').update({ password_hash: await hashPassword(password) }).eq('id', userId),
    'accounts.reset_password',
  );
  await revokeAllSessions(userId);
  await writeAudit({
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'account.password_reset',
    objectType: 'app_user',
    objectId: userId,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}
