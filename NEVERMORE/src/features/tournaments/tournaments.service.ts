import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { uniqueSlug } from '@/lib/slug.helpers';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { writeAudit } from '@/features/audit/audit.service';
import { assertSubscriptionActive } from '@/features/auth/auth.guards';
import { listAccessibleTournamentIds, requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { can } from '@/features/roles/permissions.policy';
import type { SessionUser } from '@/features/auth/auth.types';
import type { PanelTournament, TournamentStatus } from '@/features/tournaments/tournaments.types';
import type { RequestMeta } from '@/lib/request-context.server';

type Row = {
  id: string;
  owner_id: string;
  slug: string;
  title: string;
  description: string;
  publish_status: 'draft' | 'published';
  is_visible: boolean;
  status: TournamentStatus;
  starts_at: string | null;
  ends_at: string | null;
  prize_text: string | null;
  format_text: string | null;
  banner_path: string | null;
  organizer_url: string | null;
  captain_chat_url: string | null;
  created_at: string;
  app_users: { username: string } | null;
  stages: Array<{ count: number }> | null;
};

const COLUMNS =
  'id, owner_id, slug, title, description, publish_status, is_visible, status, starts_at, ends_at, prize_text, format_text, banner_path, organizer_url, captain_chat_url, created_at, app_users!tournaments_owner_id_fkey(username), stages(count)';

function toPanel(r: Row): PanelTournament {
  return {
    id: r.id,
    ownerId: r.owner_id,
    ownerUsername: r.app_users?.username ?? null,
    slug: r.slug,
    title: r.title,
    description: r.description,
    publishStatus: r.publish_status,
    isVisible: r.is_visible,
    status: r.status,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    prizeText: r.prize_text,
    formatText: r.format_text,
    bannerUrl: publicStorageUrl(r.banner_path),
    bannerPath: r.banner_path,
    organizerUrl: r.organizer_url,
    captainChatUrl: r.captain_chat_url,
    createdAt: r.created_at,
    stagesCount: r.stages?.[0]?.count ?? 0,
  };
}

export type TournamentFields = {
  title: string;
  description: string;
  startsAt: string | null;
  endsAt: string | null;
  prizeText: string | null;
  formatText: string | null;
};

function fieldsToRow(f: TournamentFields) {
  return {
    title: f.title,
    description: f.description,
    starts_at: f.startsAt,
    ends_at: f.endsAt,
    prize_text: f.prizeText,
    format_text: f.formatText,
  };
}

/** Турниры, доступные пользователю: владелец платформы видит все, остальные — свои и назначенные. */
export async function listPanelTournaments(user: SessionUser): Promise<PanelTournament[]> {
  const scope = await listAccessibleTournamentIds(user);
  if (scope !== 'all' && scope.length === 0) return [];
  let query = getDb().from('tournaments').select(COLUMNS).order('created_at', { ascending: false }).limit(200);
  if (scope !== 'all') query = query.in('id', scope);
  const list = (unwrap(await query, 'tournaments.list') as unknown as Row[]).map(toPanel);
  if (!list.length) return list;
  // Счётчики для карточек: группы и команды в слотах — одним запросом
  const groups = unwrap(
    await getDb().from('groups').select('tournament_id, group_slots(team_id)').in('tournament_id', list.map((t) => t.id)).not('group_slots.team_id', 'is', null).limit(5000),
    'tournaments.counts',
  ) as unknown as Array<{ tournament_id: string; group_slots: Array<{ team_id: string }> | null }>;
  const counts = new Map<string, { groups: number; teams: number }>();
  for (const g of groups) {
    const c = counts.get(g.tournament_id) ?? { groups: 0, teams: 0 };
    c.groups += 1;
    c.teams += (g.group_slots ?? []).length;
    counts.set(g.tournament_id, c);
  }
  return list.map((t) => ({ ...t, groupsCount: counts.get(t.id)?.groups ?? 0, teamsCount: counts.get(t.id)?.teams ?? 0 }));
}

export async function getPanelTournament(user: SessionUser, id: string): Promise<PanelTournament> {
  await requireTournamentAccess(user, id, 'tournament.view');
  const row = unwrapMaybe(await getDb().from('tournaments').select(COLUMNS).eq('id', id).maybeSingle(), 'tournaments.get') as unknown as Row | null;
  if (!row) throw new AppError('not_found', 'Турнир не найден');
  return toPanel(row);
}

export async function createTournament(user: SessionUser, fields: TournamentFields, meta: RequestMeta): Promise<string> {
  if (!can({ id: user.id, role: user.role, isActive: user.isActive, authMethod: user.authMethod }, 'tournament.create')) {
    throw new AppError('forbidden');
  }
  assertSubscriptionActive(user);
  const created = unwrap(
    await getDb()
      .from('tournaments')
      .insert({ ...fieldsToRow(fields), owner_id: user.id, slug: uniqueSlug(fields.title, 'cup') })
      .select('id, slug')
      .single(),
    'tournaments.create',
  ) as { id: string; slug: string };
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'tournament.created',
    objectType: 'tournament',
    objectId: created.id,
    tournamentId: created.id,
    after: { title: fields.title, slug: created.slug },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return created.id;
}

export async function updateTournament(
  user: SessionUser,
  id: string,
  fields: TournamentFields & { status: TournamentStatus },
  meta: RequestMeta,
): Promise<void> {
  await requireTournamentAccess(user, id, 'tournament.edit');
  const before = await getPanelTournament(user, id);
  unwrap(
    await getDb().from('tournaments').update({ ...fieldsToRow(fields), status: fields.status }).eq('id', id),
    'tournaments.update',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'tournament.updated',
    objectType: 'tournament',
    objectId: id,
    tournamentId: id,
    before: { title: before.title, status: before.status, starts_at: before.startsAt, ends_at: before.endsAt },
    after: { title: fields.title, status: fields.status, starts_at: fields.startsAt, ends_at: fields.endsAt },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

/** Публикация: статус и видимость меняются вместе, чтобы черновик никогда не стал публичным случайно. */
export async function setTournamentPublished(user: SessionUser, id: string, publish: boolean, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, id, 'tournament.publish');
  unwrap(
    await getDb()
      .from('tournaments')
      .update({ publish_status: publish ? 'published' : 'draft', is_visible: publish })
      .eq('id', id),
    'tournaments.publish',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: publish ? 'tournament.published' : 'tournament.unpublished',
    objectType: 'tournament',
    objectId: id,
    tournamentId: id,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function deleteTournament(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, id, 'tournament.delete');
  const before = await getPanelTournament(user, id);
  // Аудит пишется до удаления: tournament_id в журнале обнулится каскадом, данные останутся в before_data
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'tournament.deleted',
    objectType: 'tournament',
    objectId: id,
    before: { title: before.title, slug: before.slug, owner_id: before.ownerId },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  unwrap(await getDb().from('tournaments').delete().eq('id', id), 'tournaments.delete');
}


/** Ссылки турнира в Telegram: канал/чат организатора (на сайте) и капчат (капитанам после регистрации). */
export async function setTournamentLinks(user: SessionUser, id: string, links: { organizerUrl: string | null; captainChatUrl: string | null }, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, id, 'tournament.edit');
  unwrap(await getDb().from('tournaments').update({ organizer_url: links.organizerUrl, captain_chat_url: links.captainChatUrl }).eq('id', id), 'tournaments.links');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'tournament.links', objectType: 'tournament', objectId: id, tournamentId: id, after: { organizer: Boolean(links.organizerUrl), captainChat: Boolean(links.captainChatUrl) }, ip: meta.ip, userAgent: meta.userAgent });
}
