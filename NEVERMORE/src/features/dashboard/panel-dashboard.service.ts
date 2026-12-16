import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { listAccessibleTournamentIds } from '@/features/roles/tournament-access.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { GroupStatus } from '@/features/stages/stages.types';

/**
 * «Пульт» главной панели: что требует действий в ближайшие часы по всем доступным турнирам.
 * Только чтение; права на действия проверяются на страницах, куда ведут ссылки.
 */
export type DashboardGroup = {
  id: string;
  name: string;
  tournamentId: string;
  tournamentTitle: string;
  stageName: string;
  status: GroupStatus;
  startsAt: string | null;
  capacity: number;
  filled: number;
  confirmed: number;
};

export type DashboardAttention = { kind: 'unpublished_results'; tournamentId: string; tournamentTitle: string; groupId: string; groupName: string; count: number };

/** Открытые жалобы по турнирам — первая строка «Требует внимания» */
export type DashboardDisputes = { tournamentId: string; tournamentTitle: string; count: number };

export type PanelDashboard = { soon: DashboardGroup[]; attention: DashboardAttention[]; disputes: DashboardDisputes[] };

type GroupRow = {
  id: string;
  name: string;
  tournament_id: string;
  status: GroupStatus;
  starts_at: string | null;
  capacity: number;
  tournaments: { title: string } | null;
  stages: { name: string } | null;
  group_slots: Array<{ team_id: string | null; confirmed_at: string | null }> | null;
};

const WINDOW_HOURS = 36;

export async function getPanelDashboard(user: SessionUser): Promise<PanelDashboard> {
  const ids = await listAccessibleTournamentIds(user);
  if (ids !== 'all' && ids.length === 0) return { soon: [], attention: [], disputes: [] };
  const db = getDb();
  const now = Date.now();
  const from = new Date(now - 3 * 3600_000).toISOString();
  const to = new Date(now + WINDOW_HOURS * 3600_000).toISOString();

  let groupsQ = db
    .from('groups')
    .select('id, name, tournament_id, status, starts_at, capacity, tournaments(title), stages(name), group_slots(team_id, confirmed_at)')
    .gte('starts_at', from)
    .lte('starts_at', to)
    .neq('status', 'finished')
    .order('starts_at', { ascending: true })
    .limit(12);
  if (ids !== 'all') groupsQ = groupsQ.in('tournament_id', ids);

  let matchesQ = db
    .from('matches')
    .select('group_id, tournament_id, results_revision, finalized_revision, groups(name), tournaments(title)')
    .gt('results_revision', 0)
    .order('updated_at', { ascending: false })
    .limit(300);
  if (ids !== 'all') matchesQ = matchesQ.in('tournament_id', ids);

  let disputesQ = db.from('disputes').select('tournament_id, tournaments(title)').eq('status', 'open').limit(200);
  if (ids !== 'all') disputesQ = disputesQ.in('tournament_id', ids);

  const [groupsRes, matchesRes, disputesRes] = await Promise.all([groupsQ, matchesQ, disputesQ]);
  const disputeRows = unwrap(disputesRes, 'dashboard.disputes') as unknown as Array<{ tournament_id: string; tournaments: { title: string } | null }>;
  const disputes = new Map<string, DashboardDisputes>();
  for (const d of disputeRows) {
    const cur = disputes.get(d.tournament_id) ?? { tournamentId: d.tournament_id, tournamentTitle: d.tournaments?.title ?? '', count: 0 };
    cur.count += 1;
    disputes.set(d.tournament_id, cur);
  }
  const groups = unwrap(groupsRes, 'dashboard.groups') as unknown as GroupRow[];
  const matchRows = unwrap(matchesRes, 'dashboard.matches') as unknown as Array<{
    group_id: string;
    tournament_id: string;
    results_revision: number;
    finalized_revision: number | null;
    groups: { name: string } | null;
    tournaments: { title: string } | null;
  }>;

  const attentionByGroup = new Map<string, DashboardAttention>();
  for (const m of matchRows) {
    if (m.finalized_revision === m.results_revision) continue;
    const a = attentionByGroup.get(m.group_id);
    if (a) a.count += 1;
    else
      attentionByGroup.set(m.group_id, {
        kind: 'unpublished_results',
        tournamentId: m.tournament_id,
        tournamentTitle: m.tournaments?.title ?? '',
        groupId: m.group_id,
        groupName: m.groups?.name ?? '',
        count: 1,
      });
  }

  return {
    soon: groups.map((g) => {
      const slots = g.group_slots ?? [];
      return {
        id: g.id,
        name: g.name,
        tournamentId: g.tournament_id,
        tournamentTitle: g.tournaments?.title ?? '',
        stageName: g.stages?.name ?? '',
        status: g.status,
        startsAt: g.starts_at,
        capacity: g.capacity,
        filled: slots.filter((s) => s.team_id).length,
        confirmed: slots.filter((s) => s.team_id && s.confirmed_at).length,
      };
    }),
    attention: [...attentionByGroup.values()].slice(0, 8),
    disputes: [...disputes.values()],
  };
}
