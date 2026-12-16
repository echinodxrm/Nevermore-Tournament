import 'server-only';
import { cachedPublic } from '@/lib/public-cache.server';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { loadTournamentPoints } from '@/features/points/points.service';
import { describePlacementPoints, describeTiebreakOrder, parsePointsSnapshot, snapshotToConfig, type PointsConfig } from '@/features/results/points.config';
import { computeStandings } from '@/features/results/standings.calculator';
import { forecastStage } from '@/features/results/stage-forecast.calculator';
import {
  countDistinctTeams,
  toPublicStandings,
  toPublicCatalogTournament,
  type PublicCatalogTournament,
  toPublicMatch,
  toPublicStage,
  toPublicTeamRef,
  toPublicTournament,
  type MatchRowForPublic,
  type PublicMatch,
  type PublicPointsRule,
  type PublicStage,
  type PublicStandings,
  type PublicTeam,
  type PublicTeamRef,
  type PublicTournament,
  type StageRowForPublic,
  type TeamRowForPublic,
  type TournamentRowForPublic,
} from '@/features/public/public-dto.mappers';

const TOURNAMENT_COLUMNS = 'id, slug, title, description, banner_path, publish_status, is_visible, status, starts_at, ends_at, prize_text, format_text, organizer_url';
const TEAM_COLUMNS = 'id, slug, name, tag, logo_path';
const STAGE_TREE = `id, name, position, status, is_final, games_count, points_snapshot, stream_url, stream_enabled, groups(id, name, position, capacity, status, starts_at, map_name, manual_order, group_slots(slot_number, confirmed_at, teams(${TEAM_COLUMNS})))`;
const MATCH_COLUMNS = 'id, starts_at, status, map_name, game_number, tournaments!inner(slug, title, publish_status, is_visible), stages(name), groups(name)';

type TournamentWithStages = TournamentRowForPublic & { stages: StageRowForPublic[] | null };

export async function listPublicTournaments(limit = 50): Promise<PublicCatalogTournament[]> {
  return cachedPublic(`tournaments:${limit}`, () => loadPublicTournaments(limit));
}

async function loadPublicTournaments(limit: number): Promise<PublicCatalogTournament[]> {
  const rows = unwrap(
    await getDb()
      .from('tournaments')
      .select(`${TOURNAMENT_COLUMNS}, stages(id, name, position, status, is_final, games_count, groups(id, name, position, capacity, status, starts_at, map_name, group_slots(slot_number, confirmed_at, teams(${TEAM_COLUMNS}))))`)
      .eq('publish_status', 'published')
      .eq('is_visible', true)
      .order('starts_at', { ascending: true, nullsFirst: false })
      .limit(limit),
    'public.tournaments',
  ) as unknown as TournamentWithStages[];
  const now = new Date();
  return rows.map((r) => toPublicCatalogTournament(r, publicStorageUrl, now)).filter((t): t is PublicCatalogTournament => t !== null);
}

export type PublicTournamentPage = {
  tournament: PublicTournament;
  stages: PublicStage[];
  /** Таблицы групп по опубликованным играм: ключ — id группы. */
  standings: Record<string, PublicStandings>;
  /** Правило очков для каждой стадии: ключ — id стадии. */
  pointsRules: Record<string, PublicPointsRule>;
};

export async function getPublicTournament(slug: string): Promise<PublicTournamentPage | null> {
  return cachedPublic(`tournament:${slug}`, () => loadPublicTournament(slug));
}

async function loadPublicTournament(slug: string): Promise<PublicTournamentPage | null> {
  if (!/^[a-z0-9-]{3,64}$/.test(slug)) return null;
  const row = unwrapMaybe(
    await getDb()
      .from('tournaments')
      .select(`${TOURNAMENT_COLUMNS}, stages(${STAGE_TREE})`)
      .eq('slug', slug)
      .eq('publish_status', 'published')
      .eq('is_visible', true)
      .maybeSingle(),
    'public.tournament',
  ) as unknown as TournamentWithStages | null;
  if (!row) return null;
  const tournament = toPublicTournament(row, countDistinctTeams(row.stages ?? []), publicStorageUrl);
  if (!tournament) return null;
  const stageRows = [...(row.stages ?? [])].sort((a, b) => a.position - b.position);
  const stages = stageRows.map((s) => toPublicStage(s, publicStorageUrl));
  const { standings, pointsRules } = await buildPublicStandings(row.id, stageRows);
  return { tournament, stages, standings, pointsRules };
}

type PublishedMatch = { id: string; group_id: string; game_number: number; finalized_revision: number; finalize_count: number };
type RevisionRows = { match_id: string; revision: number; rows: Array<{ team_id: string; place: number | null; kills: number; absent: boolean }> };

/**
 * Публичные таблицы: зрители видят ровно опубликованные ревизии игр (matches.finalized_revision),
 * а не текущие правки судьи. Очки — по снимку стадии, если он есть.
 */
async function buildPublicStandings(
  tournamentId: string,
  stageRows: StageRowForPublic[],
): Promise<{ standings: Record<string, PublicStandings>; pointsRules: Record<string, PublicPointsRule> }> {
  const db = getDb();
  const tournamentPoints = await loadTournamentPoints(tournamentId);
  const configByStage = new Map<string, { config: PointsConfig; provisional: boolean }>();
  const pointsRules: Record<string, PublicPointsRule> = {};
  for (const s of stageRows) {
    const snapshot = parsePointsSnapshot(s.points_snapshot);
    const entry = snapshot ? { config: snapshotToConfig(snapshot), provisional: false } : { config: tournamentPoints.config, provisional: true };
    configByStage.set(s.id, entry);
    pointsRules[s.id] = {
      placement: describePlacementPoints(entry.config.placementPoints),
      killPoints: entry.config.killPoints,
      tiebreak: describeTiebreakOrder(entry.config.tiebreakOrder),
      provisional: entry.provisional,
    };
  }

  const matches = unwrap(
    await db
      .from('matches')
      .select('id, group_id, game_number, finalized_revision, finalize_count')
      .eq('tournament_id', tournamentId)
      .not('finalized_revision', 'is', null)
      .limit(2000),
    'public.published_matches',
  ) as PublishedMatch[];
  if (matches.length === 0) return { standings: {}, pointsRules };

  const revisions = unwrap(
    await db
      .from('result_revisions')
      .select('match_id, revision, rows')
      .in('match_id', matches.map((m) => m.id))
      .in('revision', [...new Set(matches.map((m) => m.finalized_revision))])
      .limit(5000),
    'public.published_revisions',
  ) as RevisionRows[];
  const published = new Map(matches.map((m) => [m.id, m]));
  const rowsByMatch = new Map<string, RevisionRows['rows']>();
  for (const r of revisions) if (published.get(r.match_id)?.finalized_revision === r.revision) rowsByMatch.set(r.match_id, r.rows);

  // Команды: из слотов групп + участники опубликованных игр (если их потом заменили)
  const teamsById = new Map<string, TeamRowForPublic>();
  for (const s of stageRows) for (const g of s.groups ?? []) for (const slot of g.group_slots ?? []) if (slot.teams) teamsById.set(slot.teams.id, slot.teams);
  const missing = [...new Set([...rowsByMatch.values()].flat().map((r) => r.team_id))].filter((id) => !teamsById.has(id));
  if (missing.length > 0) {
    const extra = unwrap(await db.from('teams').select(TEAM_COLUMNS).in('id', missing), 'public.standings_teams') as TeamRowForPublic[];
    extra.forEach((t) => teamsById.set(t.id, t));
  }

  const standings: Record<string, PublicStandings> = {};
  for (const s of stageRows) {
    const entry = configByStage.get(s.id);
    if (!entry) continue;
    for (const g of s.groups ?? []) {
      const games = matches
        .filter((m) => m.group_id === g.id && rowsByMatch.has(m.id))
        .map((m) => ({
          gameNumber: m.game_number,
          rows: (rowsByMatch.get(m.id) ?? []).map((r) => ({ teamId: r.team_id, place: r.place, kills: r.kills, absent: r.absent })),
        }));
      if (games.length === 0) continue;
      const slotTeams = [...(g.group_slots ?? [])].sort((a, b) => a.slot_number - b.slot_number).map((x) => x.teams?.id).filter((id): id is string => !!id);
      const manualOrder = Array.isArray(g.manual_order) ? (g.manual_order as unknown[]).filter((x): x is string => typeof x === 'string') : [];
      const table = computeStandings(slotTeams, games, entry.config, manualOrder);
      const groupMatches = matches.filter((m) => m.group_id === g.id);
      const forecast = forecastStage(table.rows, games.length, s.games_count);
      standings[g.id] = toPublicStandings(
        {
          rows: table.rows,
          gamesPublished: games.length,
          updated: groupMatches.some((m) => m.finalize_count > 1),
          gamesTotal: s.games_count,
          projected: forecast && !forecast.final ? new Map(forecast.rows.map((f) => [f.teamId, f.projected])) : undefined,
        },
        teamsById,
        publicStorageUrl,
      );
    }
  }
  return { standings, pointsRules };
}

export async function listPublicMatches(params: { from: Date; to?: Date; limit: number; tournamentSlug?: string }): Promise<PublicMatch[]> {
  // Ключ — с точностью до минуты: «последние 3 часа» у соседних запросов совпадают
  const minute = (d: Date | undefined) => (d ? Math.floor(d.getTime() / 60_000) : '');
  return cachedPublic(`matches:${minute(params.from)}:${minute(params.to)}:${params.limit}:${params.tournamentSlug ?? ''}`, () => loadPublicMatches(params));
}

async function loadPublicMatches(params: { from: Date; to?: Date; limit: number; tournamentSlug?: string }): Promise<PublicMatch[]> {
  let query = getDb()
    .from('matches')
    .select(MATCH_COLUMNS)
    .eq('tournaments.publish_status', 'published')
    .eq('tournaments.is_visible', true)
    .gte('starts_at', params.from.toISOString())
    .order('starts_at', { ascending: true })
    .limit(params.limit);
  if (params.to) query = query.lt('starts_at', params.to.toISOString());
  if (params.tournamentSlug) query = query.eq('tournaments.slug', params.tournamentSlug);
  const rows = unwrap(await query, 'public.matches') as unknown as MatchRowForPublic[];
  return rows.map(toPublicMatch).filter((m): m is PublicMatch => m !== null);
}

/** Команды, которые участвуют хотя бы в одном опубликованном турнире. */
export async function listPublicTeams(limit = 300): Promise<PublicTeam[]> {
  return cachedPublic(`teams:${limit}`, () => loadPublicTeams(limit));
}

async function loadPublicTeams(limit: number): Promise<PublicTeam[]> {
  const db = getDb();
  const tournaments = unwrap(
    await db.from('tournaments').select('id').eq('publish_status', 'published').eq('is_visible', true).limit(1000),
    'public.teams.tournaments',
  ) as Array<{ id: string }>;
  if (tournaments.length === 0) return [];
  const groups = unwrap(
    await db.from('groups').select('id, tournament_id').in('tournament_id', tournaments.map((t) => t.id)).limit(5000),
    'public.teams.groups',
  ) as Array<{ id: string; tournament_id: string }>;
  if (groups.length === 0) return [];
  const groupTournament = new Map(groups.map((g) => [g.id, g.tournament_id]));
  const slots = unwrap(
    await db.from('group_slots').select('team_id, group_id').in('group_id', groups.map((g) => g.id)).not('team_id', 'is', null).limit(20000),
    'public.teams.slots',
  ) as Array<{ team_id: string; group_id: string }>;
  const tournamentsByTeam = new Map<string, Set<string>>();
  for (const s of slots) {
    const t = groupTournament.get(s.group_id);
    if (!t) continue;
    const set = tournamentsByTeam.get(s.team_id) ?? new Set<string>();
    set.add(t);
    tournamentsByTeam.set(s.team_id, set);
  }
  if (tournamentsByTeam.size === 0) return [];
  const teams = unwrap(
    await db.from('teams').select(TEAM_COLUMNS).in('id', [...tournamentsByTeam.keys()].slice(0, limit)).order('name'),
    'public.teams.list',
  ) as TeamRowForPublic[];
  return teams.map((t) => ({ ...toPublicTeamRef(t, publicStorageUrl), tournamentsCount: tournamentsByTeam.get(t.id)?.size ?? 0 }));
}

export type PublicTeamHistoryItem = { tournamentSlug: string; tournamentTitle: string; stageName: string; groupName: string; slotNumber: number };

export async function getPublicTeam(slug: string): Promise<{ team: PublicTeamRef; history: PublicTeamHistoryItem[] } | null> {
  return cachedPublic(`team:${slug}`, () => loadPublicTeam(slug));
}

async function loadPublicTeam(slug: string): Promise<{ team: PublicTeamRef; history: PublicTeamHistoryItem[] } | null> {
  if (!/^[a-z0-9-]{2,64}$/.test(slug)) return null;
  const db = getDb();
  const team = unwrapMaybe(await db.from('teams').select(TEAM_COLUMNS).eq('slug', slug).maybeSingle(), 'public.team') as TeamRowForPublic | null;
  if (!team) return null;
  const slots = unwrap(
    await db
      .from('group_slots')
      .select('slot_number, groups!inner(name, stages!inner(name, position), tournaments!inner(slug, title, publish_status, is_visible, starts_at))')
      .eq('team_id', team.id)
      .eq('groups.tournaments.publish_status', 'published')
      .eq('groups.tournaments.is_visible', true)
      .limit(200),
    'public.team.history',
  ) as unknown as Array<{
    slot_number: number;
    groups: { name: string; stages: { name: string; position: number }; tournaments: { slug: string; title: string; publish_status: string; is_visible: boolean; starts_at: string | null } };
  }>;
  const visible = slots.filter((s) => s.groups.tournaments.publish_status === 'published' && s.groups.tournaments.is_visible);
  // Команда без участия в опубликованных турнирах публично не показывается
  if (visible.length === 0) return null;
  const history = visible
    .sort((a, b) => (b.groups.tournaments.starts_at ?? '').localeCompare(a.groups.tournaments.starts_at ?? '') || a.groups.stages.position - b.groups.stages.position)
    .map((s) => ({
      tournamentSlug: s.groups.tournaments.slug,
      tournamentTitle: s.groups.tournaments.title,
      stageName: s.groups.stages.name,
      groupName: s.groups.name,
      slotNumber: s.slot_number,
    }));
  return { team: toPublicTeamRef(team, publicStorageUrl), history };
}
