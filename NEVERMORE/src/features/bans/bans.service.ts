import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Бан-лист (защита от подставных игроков). Бан организатора действует в его турнирах,
 * бан площадки — везде. Проверяется в базе при каждой заявке и перепроверке /proof
 * (player_banned): забаненный игрок не засчитывается в состав.
 */
export type PlayerBan = {
  id: string;
  scope: 'platform' | 'own';
  telegramUserId: number | null;
  username: string | null;
  pubgId: string | null;
  reason: string;
  expiresAt: string | null;
  createdAt: string;
  createdBy: string | null;
  active: boolean;
};

type Row = {
  id: string;
  owner_id: string | null;
  telegram_user_id: number | null;
  pubg_id: string | null;
  reason: string;
  expires_at: string | null;
  created_at: string;
  app_users: { username: string } | null;
};

function requireBansUser(user: SessionUser): void {
  if (!can(toActor(user), 'bans.manage')) throw new AppError('forbidden');
}

export async function listBans(user: SessionUser): Promise<PlayerBan[]> {
  requireBansUser(user);
  const platform = can(toActor(user), 'bans.platform');
  let q = getDb()
    .from('player_bans')
    .select('id, owner_id, telegram_user_id, pubg_id, reason, expires_at, created_at, app_users!player_bans_created_by_fkey(username)')
    .order('created_at', { ascending: false })
    .limit(500);
  // Организатор видит свой список и общие баны площадки (они тоже действуют в его турнирах)
  q = platform ? q : q.or(`owner_id.eq.${user.id},owner_id.is.null`);
  const rows = unwrap(await q, 'bans.list') as unknown as Row[];
  const ids = [...new Set(rows.map((r) => r.telegram_user_id).filter((v): v is number => v !== null))];
  const names = new Map<number, string | null>();
  if (ids.length > 0) {
    const tg = unwrap(await getDb().from('tg_users').select('telegram_user_id, last_username').in('telegram_user_id', ids), 'bans.names') as Array<{
      telegram_user_id: number;
      last_username: string | null;
    }>;
    for (const t of tg) names.set(t.telegram_user_id, t.last_username);
  }
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    scope: r.owner_id === null ? 'platform' : 'own',
    telegramUserId: r.telegram_user_id,
    username: r.telegram_user_id ? (names.get(r.telegram_user_id) ?? null) : null,
    pubgId: r.pubg_id,
    reason: r.reason,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    createdBy: r.app_users?.username ?? null,
    active: r.expires_at === null || new Date(r.expires_at).getTime() > now,
  }));
}

export type BanInput = { kind: 'username' | 'telegram' | 'pubg'; target: string; reason: string; days: number; platform: boolean };

export async function createBan(user: SessionUser, input: BanInput, meta: RequestMeta): Promise<void> {
  requireBansUser(user);
  if (input.platform && !can(toActor(user), 'bans.platform')) throw new AppError('forbidden', 'Общий бан площадки ставит владелец');
  const target = input.target.replace(/^@/, '');
  let telegramUserId: number | null = null;
  let pubgId: string | null = null;
  if (input.kind === 'pubg') pubgId = target;
  else if (input.kind === 'telegram') telegramUserId = Number(target);
  else {
    const found = unwrapMaybe(
      await getDb().from('tg_users').select('telegram_user_id').ilike('last_username', target.replace(/[%_\\]/g, (c) => `\\${c}`)).limit(1).maybeSingle(),
      'bans.find_user',
    ) as { telegram_user_id: number } | null;
    if (!found) {
      throw new AppError('validation', 'Этот ник ещё не писал боту — бан по нику невозможен. Укажите Telegram ID или PUBG ID', { target: 'Ник не найден' });
    }
    telegramUserId = found.telegram_user_id;
  }
  const expiresAt = input.days > 0 ? new Date(Date.now() + input.days * 86_400_000).toISOString() : null;
  const created = unwrap(
    await getDb()
      .from('player_bans')
      .insert({ owner_id: input.platform ? null : user.id, telegram_user_id: telegramUserId, pubg_id: pubgId, reason: input.reason, expires_at: expiresAt, created_by: user.id })
      .select('id')
      .single(),
    'bans.create',
  ) as { id: string };
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'ban.created',
    objectType: 'player_ban',
    objectId: created.id,
    after: { telegram_user_id: telegramUserId, pubg_id: pubgId, platform: input.platform, days: input.days, reason: input.reason },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function deleteBan(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  requireBansUser(user);
  const row = unwrapMaybe(await getDb().from('player_bans').select('id, owner_id, telegram_user_id, pubg_id').eq('id', id).maybeSingle(), 'bans.load') as {
    id: string;
    owner_id: string | null;
    telegram_user_id: number | null;
    pubg_id: string | null;
  } | null;
  const platform = can(toActor(user), 'bans.platform');
  // Свой бан снимает автор; бан площадки и чужие — только владелец (IDOR → «не найдено»)
  if (!row || (!platform && row.owner_id !== user.id)) throw new AppError('not_found', 'Бан не найден');
  unwrap(await getDb().from('player_bans').delete().eq('id', id), 'bans.delete');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'ban.deleted',
    objectType: 'player_ban',
    objectId: id,
    before: { telegram_user_id: row.telegram_user_id, pubg_id: row.pubg_id },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}
