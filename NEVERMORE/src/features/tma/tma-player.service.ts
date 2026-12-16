import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { TMA_REG_ERRORS, type TmaProfileInput } from '@/features/tma/tma-player.schemas';

/**
 * Данные Mini App для игрока/капитана. Пользователь — только telegram_user_id из проверенной
 * сессии (SEC-22); команды капитана берутся из team_captains, а права на регистрацию
 * повторно проверяет RPC register_stage_slot.
 */

export type TmaGroup = { id: string; name: string; startsAt: string | null; capacity: number; filled: number };

export type TmaRegistration = {
  qualificationId: string;
  status: 'admitted' | 'registered' | 'reserve';
  reserveOrder: number | null;
  tournamentTitle: string;
  stageName: string;
  teamName: string;
  teamTag: string;
  deadline: string | null;
  windowOpen: boolean;
  currentGroupId: string | null;
  groups: TmaGroup[];
};

export type TmaMatch = {
  groupId: string;
  groupName: string;
  startsAt: string | null;
  status: string;
  mapName: string | null;
  stageName: string;
  tournamentTitle: string;
  tournamentSlug: string;
  teamName: string;
  slotNumber: number;
  /** Билет на слот (/ticket/…) — только для опубликованного турнира */
  ticketPath: string | null;
};

export type TmaProfile = {
  gameNick: string | null;
  pubgId: string | null;
  publicDisplayName: string | null;
  timezone: string;
  notifications: boolean;
};

async function captainTeamIds(telegramUserId: number): Promise<string[]> {
  const rows = unwrap(
    await getDb().from('team_captains').select('team_id').eq('telegram_user_id', telegramUserId).limit(50),
    'tma.captain_teams',
  ) as Array<{ team_id: string }>;
  return [...new Set(rows.map((r) => r.team_id))];
}

type QualRow = {
  id: string;
  status: TmaRegistration['status'];
  reserve_order: number | null;
  respond_by: string | null;
  stage_id: string;
  team_id: string;
  teams: { name: string; tag: string } | null;
  stages: { name: string; tournaments: { title: string } | null } | null;
};

export async function listRegistrations(telegramUserId: number, now = new Date()): Promise<TmaRegistration[]> {
  const teamIds = await captainTeamIds(telegramUserId);
  if (teamIds.length === 0) return [];
  const db = getDb();
  const quals = unwrap(
    await db
      .from('stage_qualifications')
      .select('id, status, reserve_order, respond_by, stage_id, team_id, teams(name, tag), stages(name, tournaments(title))')
      .in('team_id', teamIds)
      .in('status', ['admitted', 'registered', 'reserve'])
      .order('created_at', { ascending: false })
      .limit(20),
    'tma.qualifications',
  ) as unknown as QualRow[];
  if (quals.length === 0) return [];

  const stageIds = [...new Set(quals.map((q) => q.stage_id))];
  const [windows, slots, occupancy] = await Promise.all([
    db.from('stage_registration_windows').select('stage_id, opens_at, closes_at, closed_at').in('stage_id', stageIds),
    db.from('group_slots').select('stage_id, team_id, group_id').in('stage_id', stageIds).in('team_id', teamIds),
    Promise.all(stageIds.map(async (id) => [id, unwrap(await db.rpc('stage_groups_occupancy', { p_stage_id: id }), 'tma.occupancy')] as const)),
  ]);
  const windowBy = new Map(
    (unwrap(windows, 'tma.windows') as Array<{ stage_id: string; opens_at: string; closes_at: string; closed_at: string | null }>).map((w) => [w.stage_id, w]),
  );
  const slotBy = new Map((unwrap(slots, 'tma.slots') as Array<{ stage_id: string; team_id: string; group_id: string }>).map((s) => [`${s.stage_id}:${s.team_id}`, s.group_id]));
  const groupsBy = new Map(
    occupancy.map(([id, rows]) => [
      id,
      (rows as Array<{ group_id: string; name: string; starts_at: string | null; capacity: number; filled: number }>).map((g) => ({
        id: g.group_id,
        name: g.name,
        startsAt: g.starts_at,
        capacity: g.capacity,
        filled: g.filled,
      })),
    ]),
  );

  return quals.map((q) => {
    const w = windowBy.get(q.stage_id);
    const deadline = q.respond_by ?? w?.closes_at ?? null;
    const windowOpen =
      !!w && !w.closed_at && new Date(w.opens_at) <= now && (deadline === null || new Date(deadline) > now);
    return {
      qualificationId: q.id,
      status: q.status,
      reserveOrder: q.reserve_order,
      tournamentTitle: q.stages?.tournaments?.title ?? 'Турнир',
      stageName: q.stages?.name ?? 'Стадия',
      teamName: q.teams?.name ?? '—',
      teamTag: q.teams?.tag ?? '?',
      deadline,
      windowOpen,
      currentGroupId: slotBy.get(`${q.stage_id}:${q.team_id}`) ?? null,
      groups: groupsBy.get(q.stage_id) ?? [],
    };
  });
}

function regError(result: { ok: boolean; error?: string }): never {
  const code = result.error ?? '';
  const message = TMA_REG_ERRORS[code] ?? 'Не получилось';
  if (code === 'not_captain') throw new AppError('forbidden', message);
  if (code === 'not_found' || code === 'group_not_found') throw new AppError('not_found', message);
  throw new AppError('conflict', message);
}

export async function registerSlot(telegramUserId: number, qualificationId: string, groupId: string): Promise<{ groupName: string | null }> {
  const r = unwrap(
    await getDb().rpc('register_stage_slot', { p_qualification_id: qualificationId, p_group_id: groupId, p_telegram_user_id: telegramUserId }),
    'tma.register',
  ) as { ok: boolean; error?: string; group_name?: string };
  if (!r.ok) regError(r);
  return { groupName: r.group_name ?? null };
}

export async function declineSlot(telegramUserId: number, qualificationId: string): Promise<void> {
  const r = unwrap(
    await getDb().rpc('decline_stage_slot', { p_qualification_id: qualificationId, p_telegram_user_id: telegramUserId }),
    'tma.decline',
  ) as { ok: boolean; error?: string };
  if (!r.ok) regError(r);
}

type SlotRow = {
  slot_number: number;
  ticket_token: string;
  teams: { name: string } | null;
  groups: {
    id: string;
    name: string;
    starts_at: string | null;
    status: string;
    map_name: string | null;
    stages: { name: string } | null;
    tournaments: { title: string; slug: string; is_visible: boolean; publish_status: string } | null;
  } | null;
};

/** Ближайшие группы команд капитана (без данных лобби — их бот присылает в личку). */
export async function listMatches(telegramUserId: number, now = new Date()): Promise<TmaMatch[]> {
  const teamIds = await captainTeamIds(telegramUserId);
  if (teamIds.length === 0) return [];
  const rows = unwrap(
    await getDb()
      .from('group_slots')
      .select('slot_number, ticket_token, teams(name), groups(id, name, starts_at, status, map_name, stages(name), tournaments(title, slug, is_visible, publish_status))')
      .in('team_id', teamIds)
      .order('created_at', { ascending: false })
      .limit(100),
    'tma.matches',
  ) as unknown as SlotRow[];
  const horizon = now.getTime() - 6 * 3600_000;
  return rows
    .filter((r) => r.groups && r.groups.status !== 'finished' && (!r.groups.starts_at || new Date(r.groups.starts_at).getTime() >= horizon))
    .map((r) => {
      const g = r.groups!;
      return {
        groupId: g.id,
        groupName: g.name,
        startsAt: g.starts_at,
        status: g.status,
        mapName: g.map_name,
        stageName: g.stages?.name ?? '',
        tournamentTitle: g.tournaments?.title ?? 'Турнир',
        tournamentSlug: g.tournaments?.is_visible && g.tournaments.publish_status === 'published' ? g.tournaments.slug : '',
        teamName: r.teams?.name ?? '—',
        slotNumber: r.slot_number,
        ticketPath: g.tournaments?.is_visible && g.tournaments.publish_status === 'published' ? `/ticket/${r.ticket_token}` : null,
      };
    })
    .sort((a, b) => (a.startsAt ?? '9999').localeCompare(b.startsAt ?? '9999'))
    .slice(0, 20);
}

export async function getProfile(telegramUserId: number): Promise<TmaProfile> {
  const row = unwrapMaybe(
    await getDb()
      .from('player_profiles')
      .select('game_nick, pubg_id, public_display_name, timezone, notifications_enabled')
      .eq('telegram_user_id', telegramUserId)
      .maybeSingle(),
    'tma.profile',
  ) as { game_nick: string | null; pubg_id: string | null; public_display_name: string | null; timezone: string; notifications_enabled: boolean } | null;
  return {
    gameNick: row?.game_nick ?? null,
    pubgId: row?.pubg_id ?? null,
    publicDisplayName: row?.public_display_name ?? null,
    timezone: row?.timezone ?? 'Europe/Moscow',
    notifications: row?.notifications_enabled ?? true,
  };
}

export async function saveProfile(telegramUserId: number, input: TmaProfileInput): Promise<TmaProfile> {
  unwrap(
    await getDb().from('player_profiles').upsert(
      {
        telegram_user_id: telegramUserId,
        game_nick: input.gameNick,
        pubg_id: input.pubgId,
        public_display_name: input.publicDisplayName,
        timezone: input.timezone,
        notifications_enabled: input.notifications,
      },
      { onConflict: 'telegram_user_id' },
    ),
    'tma.profile_save',
  );
  return getProfile(telegramUserId);
}
