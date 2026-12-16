import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { logger } from '@/lib/app-logger.logger';
import { TtlCache } from '@/lib/ttl-cache';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { loadTournamentPoints } from '@/features/points/points.service';
import { parsePointsSnapshot, snapshotToConfig } from '@/features/results/points.config';
import { computeRating, mskMonthOf, mskMonthRange, previousMonth, type RatingEntry, type RatingGame, type RatingRule } from '@/features/rating/rating.calculator';

/**
 * Публичный рейтинг команд: только опубликованные игры опубликованных и видимых турниров.
 * Данные собираются раз в 5 минут (кэш), расчёт — чистым калькулятором.
 * Месячный рейтинг финалов закрывается снимком в rating_snapshots (идемпотентно).
 */

type Dataset = { games: RatingGame[]; rules: Map<string, RatingRule> };
const cache = new TtlCache<Dataset>(5 * 60_000, 2);

async function loadDataset(): Promise<Dataset> {
  const db = getDb();
  const matches = unwrap(
    await db
      .from('matches')
      .select('id, stage_id, tournament_id, finalized_revision, finalized_at, starts_at, tournaments!inner(publish_status, is_visible)')
      .not('finalized_revision', 'is', null)
      .eq('tournaments.publish_status', 'published')
      .eq('tournaments.is_visible', true)
      .order('finalized_at', { ascending: false })
      .limit(5000),
    'rating.matches',
  ) as unknown as Array<{ id: string; stage_id: string; tournament_id: string; finalized_revision: number; finalized_at: string | null; starts_at: string }>;
  if (matches.length === 0) return { games: [], rules: new Map() };
  const stageIds = [...new Set(matches.map((m) => m.stage_id))];
  const tournamentIds = [...new Set(matches.map((m) => m.tournament_id))];
  const stages = unwrap(await db.from('stages').select('id, tournament_id, is_final, points_snapshot').in('id', stageIds), 'rating.stages') as Array<{
    id: string;
    tournament_id: string;
    is_final: boolean;
    points_snapshot: unknown;
  }>;
  const tournamentPoints = new Map(await Promise.all(tournamentIds.map(async (id) => [id, (await loadTournamentPoints(id)).config] as const)));
  const rules = new Map<string, RatingRule>();
  const isFinal = new Map<string, boolean>();
  for (const s of stages) {
    const snap = parsePointsSnapshot(s.points_snapshot);
    const config = snap ? snapshotToConfig(snap) : tournamentPoints.get(s.tournament_id);
    if (config) rules.set(s.id, { placementPoints: [...config.placementPoints], killPoints: config.killPoints });
    isFinal.set(s.id, s.is_final);
  }
  const games: RatingGame[] = [];
  // Ревизии — пачками, чтобы не упереться в длину запроса
  for (let i = 0; i < matches.length; i += 300) {
    const chunk = matches.slice(i, i + 300);
    const revs = unwrap(
      await db
        .from('result_revisions')
        .select('match_id, revision, rows')
        .in('match_id', chunk.map((m) => m.id))
        .in('revision', [...new Set(chunk.map((m) => m.finalized_revision))])
        .limit(3000),
      'rating.revisions',
    ) as Array<{ match_id: string; revision: number; rows: Array<{ team_id: string; place: number | null; kills: number; absent: boolean }> }>;
    const byId = new Map(chunk.map((m) => [m.id, m]));
    for (const r of revs) {
      const m = byId.get(r.match_id);
      if (!m || m.finalized_revision !== r.revision) continue;
      games.push({
        stageId: m.stage_id,
        isFinal: isFinal.get(m.stage_id) ?? false,
        playedAt: m.finalized_at ?? m.starts_at,
        rows: r.rows.map((x) => ({ teamId: x.team_id, place: x.place, kills: x.kills, absent: x.absent })),
      });
    }
  }
  return { games, rules };
}

export type RatingTeam = { slug: string; name: string; tag: string; logoUrl: string | null };
/** teamId — только для сервера (снимок месяца); на страницу идут slug и название. */
export type RatingItem = RatingEntry & { team: RatingTeam };

async function withTeams(entries: RatingEntry[], limit: number): Promise<RatingItem[]> {
  const top = entries.slice(0, limit);
  if (top.length === 0) return [];
  const teams = unwrap(await getDb().from('teams').select('id, slug, name, tag, logo_path').in('id', top.map((e) => e.teamId)), 'rating.teams') as Array<{
    id: string;
    slug: string;
    name: string;
    tag: string;
    logo_path: string | null;
  }>;
  const byId = new Map(teams.map((t) => [t.id, t]));
  return top
    .filter((e) => byId.has(e.teamId))
    .map((e) => {
      const t = byId.get(e.teamId) as (typeof teams)[number];
      return { ...e, team: { slug: t.slug, name: t.name, tag: t.tag, logoUrl: publicStorageUrl(t.logo_path) } };
    });
}

export async function getRating(params: { finalsOnly: boolean; month: string | null; limit?: number }): Promise<RatingItem[]> {
  const data = await cache.getOrLoad('all', loadDataset);
  const range = params.month ? mskMonthRange(params.month) : null;
  const entries = computeRating(data.games, data.rules, { finalsOnly: params.finalsOnly, ...(range ?? {}) });
  return withTeams(entries, params.limit ?? 100);
}

/** Место команды в общем рейтинге (все турниры, всё время) — для профиля команды. */
export async function getTeamRatingRank(teamId: string): Promise<{ rank: number; total: number } | null> {
  const data = await cache.getOrLoad('all', loadDataset);
  const entries = computeRating(data.games, data.rules, { finalsOnly: false });
  const e = entries.find((x) => x.teamId === teamId);
  return e ? { rank: e.rank, total: entries.length } : null;
}

/**
 * Закрыть прошлый месяц, если он ещё открыт: снимок финалов месяца (топ-100).
 * Вызывается при открытии страницы рейтинга; функция в базе не даст записать снимок дважды.
 */
export async function ensurePreviousMonthClosed(now: Date = new Date()): Promise<void> {
  try {
    const prev = previousMonth(mskMonthOf(now));
    const row = unwrapMaybe(await getDb().from('rating_periods').select('status').eq('month', `${prev}-01`).maybeSingle(), 'rating.period') as { status: string } | null;
    if (row?.status === 'closed') return;
    const data = await loadDataset();
    const entries = computeRating(data.games, data.rules, { finalsOnly: true, ...mskMonthRange(prev) });
    const items = await withTeams(entries, 100);
    const res = unwrap(
      await getDb().rpc('close_rating_period', {
        p_month: `${prev}-01`,
        p_rows: items.map((e) => ({ rank: e.rank, team_id: e.teamId, team_name: e.team.name, team_tag: e.team.tag, team_slug: e.team.slug, points: e.points, kills: e.kills, games: e.games, wwcd: e.wwcd })),
      }),
      'rating.close',
    ) as { ok: boolean; already?: boolean; error?: string };
    if (!res.ok) logger.warn('rating.close_rejected', { error: res.error });
    else if (!res.already) logger.info('rating.period_closed', { month: prev, rows: items.length });
  } catch (error) {
    logger.error('rating.close_failed', { error });
  }
}

export type ArchiveMonth = { month: string; rows: Array<{ rank: number; teamName: string; teamTag: string; teamSlug: string | null; points: number; kills: number; games: number; wwcd: number }> };
export type HallOfFame = Array<{ teamName: string; teamTag: string; teamSlug: string | null; titles: number; months: string[] }>;

export async function getRatingArchive(): Promise<{ months: ArchiveMonth[]; hall: HallOfFame }> {
  const rows = unwrap(
    await getDb().from('rating_snapshots').select('month, rank, team_name, team_tag, team_slug, points, kills, games, wwcd').lte('rank', 10).order('month', { ascending: false }).order('position').limit(600),
    'rating.archive',
  ) as Array<{ month: string; rank: number; team_name: string; team_tag: string; team_slug: string | null; points: number | string; kills: number; games: number; wwcd: number }>;
  const byMonth = new Map<string, ArchiveMonth>();
  const hall = new Map<string, HallOfFame[number]>();
  for (const r of rows) {
    const month = r.month.slice(0, 7);
    const entry = byMonth.get(month) ?? { month, rows: [] };
    entry.rows.push({ rank: r.rank, teamName: r.team_name, teamTag: r.team_tag, teamSlug: r.team_slug, points: Number(r.points), kills: r.kills, games: r.games, wwcd: r.wwcd });
    byMonth.set(month, entry);
    if (r.rank === 1) {
      const key = r.team_slug ?? r.team_name;
      const h = hall.get(key) ?? { teamName: r.team_name, teamTag: r.team_tag, teamSlug: r.team_slug, titles: 0, months: [] };
      h.titles += 1;
      h.months.push(month);
      hall.set(key, h);
    }
  }
  return { months: [...byMonth.values()], hall: [...hall.values()].sort((a, b) => b.titles - a.titles || a.teamName.localeCompare(b.teamName)) };
}

export async function getTeamRatingRankBySlug(slug: string): Promise<{ rank: number; total: number } | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/.test(slug)) return null;
  const team = unwrapMaybe(await getDb().from('teams').select('id').eq('slug', slug).maybeSingle(), 'rating.team_slug') as { id: string } | null;
  return team ? getTeamRatingRank(team.id) : null;
}
