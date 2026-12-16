import 'server-only';
import { randomBytes } from 'node:crypto';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadGroupInTournament } from '@/features/stages/stages.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Билет на слот (SEC-26): /ticket/<токен>. Токен непредсказуемый (16 случайных байт), не id слота;
 * страница только для опубликованных турниров, без контактов: состав — публичные имена
 * из профилей Mini App. Организатор может перевыпустить токен — старая ссылка перестанет работать.
 */

export const TICKET_TOKEN_RE = /^[0-9a-f]{32}$/;

export type PublicTicket = {
  token: string;
  tournament: { title: string; slug: string; bannerUrl: string | null };
  stageName: string;
  groupName: string;
  slotNumber: number;
  startsAt: string | null;
  mapName: string | null;
  team: { name: string; tag: string; slug: string; logoUrl: string | null };
  roster: string[];
};

type SlotRow = {
  slot_number: number;
  team_id: string | null;
  teams: { name: string; tag: string; slug: string; logo_path: string | null } | null;
  groups: {
    name: string;
    starts_at: string | null;
    map_name: string | null;
    tournament_id: string;
    stages: { name: string } | null;
    tournaments: { title: string; slug: string; banner_path: string | null; publish_status: string; is_visible: boolean } | null;
  } | null;
};

export async function getPublicTicket(token: string): Promise<PublicTicket | null> {
  if (!TICKET_TOKEN_RE.test(token)) return null;
  const row = unwrapMaybe(
    await getDb()
      .from('group_slots')
      .select('slot_number, team_id, teams(name, tag, slug, logo_path), groups(name, starts_at, map_name, tournament_id, stages(name), tournaments(title, slug, banner_path, publish_status, is_visible))')
      .eq('ticket_token', token)
      .maybeSingle(),
    'ticket.get',
  ) as unknown as SlotRow | null;
  const g = row?.groups;
  const t = g?.tournaments;
  if (!row || !row.team_id || !row.teams || !g || !t || t.publish_status !== 'published' || !t.is_visible) return null;

  // Состав: засчитанный ростер /proof этой команды в турнире → публичные имена из профилей
  const roster = unwrapMaybe(await getDb().from('rosters').select('id').eq('tournament_id', g.tournament_id).eq('team_id', row.team_id).maybeSingle(), 'ticket.roster') as { id: string } | null;
  let names: string[] = [];
  if (roster) {
    const members = unwrap(await getDb().from('roster_members').select('telegram_user_id').eq('roster_id', roster.id).limit(15), 'ticket.members') as Array<{ telegram_user_id: number }>;
    if (members.length) {
      const profiles = unwrap(
        await getDb().from('player_profiles').select('public_display_name, game_nick').in('telegram_user_id', members.map((m) => m.telegram_user_id)),
        'ticket.profiles',
      ) as Array<{ public_display_name: string | null; game_nick: string | null }>;
      names = profiles.map((p) => p.public_display_name ?? p.game_nick).filter((n): n is string => !!n).sort((a, b) => a.localeCompare(b));
    }
  }
  return {
    token,
    tournament: { title: t.title, slug: t.slug, bannerUrl: publicStorageUrl(t.banner_path) },
    stageName: g.stages?.name ?? '',
    groupName: g.name,
    slotNumber: row.slot_number,
    startsAt: g.starts_at,
    mapName: g.map_name,
    team: { name: row.teams.name, tag: row.teams.tag, slug: row.teams.slug, logoUrl: publicStorageUrl(row.teams.logo_path) },
    roster: names,
  };
}

export type PanelTicket = { slotNumber: number; teamName: string; token: string };

export async function listGroupTickets(user: SessionUser, tournamentId: string, groupId: string): Promise<PanelTicket[]> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const rows = unwrap(
    await getDb().from('group_slots').select('slot_number, ticket_token, teams(name)').eq('group_id', groupId).not('team_id', 'is', null).order('slot_number'),
    'ticket.list',
  ) as unknown as Array<{ slot_number: number; ticket_token: string; teams: { name: string } | null }>;
  return rows.map((r) => ({ slotNumber: r.slot_number, teamName: r.teams?.name ?? '—', token: r.ticket_token }));
}

export async function reissueTicket(user: SessionUser, tournamentId: string, groupId: string, slotNumber: number, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const updated = unwrap(
    await getDb().from('group_slots').update({ ticket_token: randomBytes(16).toString('hex') }).eq('group_id', groupId).eq('slot_number', slotNumber).select('id'),
    'ticket.reissue',
  ) as Array<{ id: string }>;
  if (updated.length === 0) throw new AppError('not_found', 'Слот не найден');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'slot.ticket_reissued', objectType: 'group', objectId: groupId, tournamentId, after: { slot: slotNumber }, ip: meta.ip, userAgent: meta.userAgent });
}
