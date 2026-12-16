import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { loadTournamentPoints } from '@/features/points/points.service';
import { parsePointsSnapshot, snapshotToConfig } from '@/features/results/points.config';
import { computeStandings, type Standings } from '@/features/results/standings.calculator';

/**
 * Таблица одной группы только по опубликованным ревизиям (matches.finalized_revision) —
 * ровно то, что видят зрители. Нужна автопосту: в Telegram не должны уходить черновики судьи.
 * Видимость турнира не проверяется: вызывающий сам решает, кому отдавать данные.
 */

export type PublishedGroupStandings = {
  tournament: { id: string; title: string; slug: string; isPublic: boolean };
  stage: { id: string; name: string; gamesCount: number };
  group: { id: string; name: string };
  teams: Map<string, { name: string; tag: string }>;
  standings: Standings;
  gamesPublished: number;
};

type MatchRow = { id: string; game_number: number; finalized_revision: number };
type RevisionRow = { match_id: string; revision: number; rows: Array<{ team_id: string; place: number | null; kills: number; absent: boolean }> };

export async function loadPublishedGroupStandings(tournamentId: string, groupId: string): Promise<PublishedGroupStandings | null> {
  const db = getDb();
  const group = unwrapMaybe(
    await db.from('groups').select('id, name, stage_id, manual_order').eq('id', groupId).eq('tournament_id', tournamentId).maybeSingle(),
    'published.group',
  ) as { id: string; name: string; stage_id: string; manual_order: unknown } | null;
  if (!group) return null;

  const [tRes, sRes, slotsRes, mRes, points] = await Promise.all([
    db.from('tournaments').select('id, title, slug, publish_status, is_visible').eq('id', tournamentId).single(),
    db.from('stages').select('id, name, games_count, points_snapshot').eq('id', group.stage_id).single(),
    db.from('group_slots').select('slot_number, team_id').eq('group_id', groupId).not('team_id', 'is', null).order('slot_number'),
    db.from('matches').select('id, game_number, finalized_revision').eq('group_id', groupId).not('finalized_revision', 'is', null).limit(200),
    loadTournamentPoints(tournamentId),
  ]);
  const t = unwrap(tRes, 'published.tournament') as { id: string; title: string; slug: string; publish_status: string; is_visible: boolean };
  const s = unwrap(sRes, 'published.stage') as { id: string; name: string; games_count: number; points_snapshot: unknown };
  const slots = unwrap(slotsRes, 'published.slots') as Array<{ slot_number: number; team_id: string }>;
  const matches = unwrap(mRes, 'published.matches') as MatchRow[];

  const revisions = matches.length
    ? (unwrap(
        await db
          .from('result_revisions')
          .select('match_id, revision, rows')
          .in('match_id', matches.map((m) => m.id))
          .in('revision', [...new Set(matches.map((m) => m.finalized_revision))])
          .limit(1000),
        'published.revisions',
      ) as RevisionRow[])
    : [];
  const wanted = new Map(matches.map((m) => [m.id, m]));
  const games = revisions
    .filter((r) => wanted.get(r.match_id)?.finalized_revision === r.revision)
    .map((r) => ({
      gameNumber: (wanted.get(r.match_id) as MatchRow).game_number,
      rows: r.rows.map((x) => ({ teamId: x.team_id, place: x.place, kills: x.kills, absent: x.absent })),
    }));

  const snapshot = parsePointsSnapshot(s.points_snapshot);
  const config = snapshot ? snapshotToConfig(snapshot) : points.config;
  const manualOrder = Array.isArray(group.manual_order) ? (group.manual_order as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const slotTeams = slots.map((x) => x.team_id);
  const standings = computeStandings(slotTeams, games, config, manualOrder);

  const teamIds = [...new Set([...slotTeams, ...standings.rows.map((r) => r.teamId)])];
  const teamRows = teamIds.length
    ? (unwrap(await db.from('teams').select('id, name, tag').in('id', teamIds), 'published.teams') as Array<{ id: string; name: string; tag: string }>)
    : [];

  return {
    tournament: { id: t.id, title: t.title, slug: t.slug, isPublic: t.publish_status === 'published' && t.is_visible },
    stage: { id: s.id, name: s.name, gamesCount: s.games_count },
    group: { id: group.id, name: group.name },
    teams: new Map(teamRows.map((x) => [x.id, { name: x.name, tag: x.tag }])),
    standings,
    gamesPublished: games.length,
  };
}
