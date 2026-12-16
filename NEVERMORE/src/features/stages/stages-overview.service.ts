import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { listAccessibleTournamentIds } from '@/features/roles/tournament-access.service';
import type { GroupStatus, MatchStatus } from '@/features/stages/stages.types';
import type { SessionUser } from '@/features/auth/auth.types';

export type TablesOverviewItem = {
  tournamentId: string;
  tournamentTitle: string;
  stageName: string;
  groupId: string;
  groupName: string;
  groupStatus: GroupStatus;
  startsAt: string | null;
  games: number;
  saved: number;
  published: number;
  pendingCorrections: number;
};

type GroupRow = {
  id: string;
  name: string;
  status: GroupStatus;
  starts_at: string | null;
  tournament_id: string;
  stages: { name: string; position: number } | null;
  tournaments: { title: string; status: string } | null;
  matches: Array<{ results_revision: number; finalized_revision: number | null }> | null;
};

/** «Таблицы»: группы доступных турниров с прогрессом ввода и публикации результатов. */
export async function listTablesOverview(user: SessionUser, limit = 120): Promise<TablesOverviewItem[]> {
  const scope = await listAccessibleTournamentIds(user);
  if (scope !== 'all' && scope.length === 0) return [];
  let query = getDb()
    .from('groups')
    .select('id, name, status, starts_at, tournament_id, stages(name, position), tournaments(title, status), matches(results_revision, finalized_revision)')
    .neq('status', 'draft')
    .order('starts_at', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (scope !== 'all') query = query.in('tournament_id', scope);
  const rows = unwrap(await query, 'overview.tables') as unknown as GroupRow[];
  return rows.map((g) => {
    const matches = g.matches ?? [];
    return {
      tournamentId: g.tournament_id,
      tournamentTitle: g.tournaments?.title ?? '',
      stageName: g.stages?.name ?? '',
      groupId: g.id,
      groupName: g.name,
      groupStatus: g.status,
      startsAt: g.starts_at,
      games: matches.length,
      saved: matches.filter((m) => m.results_revision > 0).length,
      published: matches.filter((m) => m.finalized_revision !== null).length,
      pendingCorrections: matches.filter((m) => m.finalized_revision !== null && m.finalized_revision !== m.results_revision).length,
    };
  });
}

export type ScheduleItem = {
  matchId: string;
  startsAt: string;
  status: MatchStatus;
  gameNumber: number;
  mapName: string | null;
  tournamentId: string;
  tournamentTitle: string;
  stageName: string;
  groupId: string;
  groupName: string;
  hasResults: boolean;
};

type MatchRow = {
  id: string;
  starts_at: string;
  status: MatchStatus;
  game_number: number;
  map_name: string | null;
  tournament_id: string;
  group_id: string;
  results_revision: number;
  tournaments: { title: string } | null;
  stages: { name: string } | null;
  groups: { name: string } | null;
};

/** Расписание панели: игры доступных турниров в окне дат (все времена в БД — UTC). */
export async function listPanelSchedule(user: SessionUser, from: Date, to: Date): Promise<{ items: ScheduleItem[]; unscheduled: number }> {
  const scope = await listAccessibleTournamentIds(user);
  if (scope !== 'all' && scope.length === 0) return { items: [], unscheduled: 0 };
  const db = getDb();
  let query = db
    .from('matches')
    .select('id, starts_at, status, game_number, map_name, tournament_id, group_id, results_revision, tournaments(title), stages(name), groups(name)')
    .gte('starts_at', from.toISOString())
    .lt('starts_at', to.toISOString())
    .order('starts_at')
    .limit(500);
  if (scope !== 'all') query = query.in('tournament_id', scope);
  let countQuery = db.from('matches').select('id', { count: 'exact', head: true }).is('starts_at', null);
  if (scope !== 'all') countQuery = countQuery.in('tournament_id', scope);
  const [rowsRes, countRes] = await Promise.all([query, countQuery]);
  const rows = unwrap(rowsRes, 'overview.schedule') as unknown as MatchRow[];
  if (countRes.error) unwrap(countRes, 'overview.unscheduled');
  return {
    items: rows.map((m) => ({
      matchId: m.id,
      startsAt: m.starts_at,
      status: m.status,
      gameNumber: m.game_number,
      mapName: m.map_name,
      tournamentId: m.tournament_id,
      tournamentTitle: m.tournaments?.title ?? '',
      stageName: m.stages?.name ?? '',
      groupId: m.group_id,
      groupName: m.groups?.name ?? '',
      hasResults: m.results_revision > 0,
    })),
    unscheduled: countRes.count ?? 0,
  };
}
