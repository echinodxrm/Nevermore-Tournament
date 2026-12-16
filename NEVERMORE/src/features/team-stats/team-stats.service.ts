import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { computeTeamStats, type TeamGame, type TeamStats } from '@/features/team-stats/team-stats.calculator';

/**
 * Статистика команды — только по опубликованным ревизиям игр опубликованных турниров (тот же
 * принцип, что у публичных таблиц, SEC-18). Поэтому её одинаково показывают и сайт, и панель:
 * организатор видит надёжность команды, не заглядывая в чужие черновики.
 */
type RevisionRow = { match_id: string; revision: number; rows: Array<{ team_id: string; place: number | null; kills: number; absent: boolean }> };
type MatchRow = {
  id: string;
  finalized_revision: number | null;
  tournament_id: string;
  stages: { is_final: boolean } | null;
  tournaments: { publish_status: string; is_visible: boolean } | null;
};

const visible = (t: { publish_status: string; is_visible: boolean } | null) => t?.publish_status === 'published' && t.is_visible === true;

export async function getTeamStats(teamId: string): Promise<TeamStats> {
  const db = getDb();
  const revisions = unwrap(
    await db.from('result_revisions').select('match_id, revision, rows').contains('rows', [{ team_id: teamId }]).limit(3000),
    'team_stats.revisions',
  ) as unknown as RevisionRow[];

  const matchIds = [...new Set(revisions.map((r) => r.match_id))];
  const matches = new Map<string, MatchRow>();
  for (let i = 0; i < matchIds.length; i += 300) {
    const chunk = unwrap(
      await db
        .from('matches')
        .select('id, finalized_revision, tournament_id, stages(is_final), tournaments(publish_status, is_visible)')
        .in('id', matchIds.slice(i, i + 300))
        .not('finalized_revision', 'is', null),
      'team_stats.matches',
    ) as unknown as MatchRow[];
    for (const m of chunk) matches.set(m.id, m);
  }

  const games: TeamGame[] = [];
  for (const r of revisions) {
    const m = matches.get(r.match_id);
    // Только та ревизия, что сейчас опубликована, и только видимые турниры
    if (!m || m.finalized_revision !== r.revision || !visible(m.tournaments)) continue;
    const row = r.rows.find((x) => x.team_id === teamId);
    if (!row) continue;
    games.push({ place: row.place, kills: row.kills, absent: row.absent, isFinal: m.stages?.is_final === true, tournamentId: m.tournament_id });
  }

  const quals = unwrap(
    await db.from('stage_qualifications').select('status, tournaments(publish_status, is_visible)').eq('team_id', teamId).in('status', ['no_show', 'declined']).limit(500),
    'team_stats.quals',
  ) as unknown as Array<{ status: 'no_show' | 'declined'; tournaments: { publish_status: string; is_visible: boolean } | null }>;
  const shown = quals.filter((q) => visible(q.tournaments));
  return computeTeamStats(games, { noShows: shown.filter((q) => q.status === 'no_show').length, declined: shown.filter((q) => q.status === 'declined').length });
}

/** Для сайта: по адресу команды, без раскрытия её id. */
export async function getTeamStatsBySlug(slug: string): Promise<TeamStats | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/.test(slug)) return null;
  const team = unwrapMaybe(await getDb().from('teams').select('id').eq('slug', slug).maybeSingle(), 'team_stats.team') as { id: string } | null;
  return team ? getTeamStats(team.id) : null;
}
