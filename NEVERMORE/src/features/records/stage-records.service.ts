import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { logger } from '@/lib/app-logger.logger';
import { loadTournamentPoints } from '@/features/points/points.service';
import { parsePointsSnapshot, snapshotToConfig } from '@/features/results/points.config';
import { computeStageRecords, RECORD_METRICS, recordsSetByMatch, type RecordGame, type StageRecord } from '@/features/records/stage-records.calculator';

/**
 * Рекорды стадий: пересчёт из опубликованных ревизий и хранение последнего расчёта
 * в stage_records (публичная страница и автопост читают оттуда).
 */

type StageGames = { games: RecordGame[]; rule: { placementPoints: number[]; killPoints: number }; streakTop: number };

async function loadStageGames(tournamentId: string, stageId: string): Promise<StageGames> {
  const db = getDb();
  const [mRes, sRes, tRes, points] = await Promise.all([
    db.from('matches').select('id, group_id, game_number, finalized_revision, finalized_at').eq('tournament_id', tournamentId).eq('stage_id', stageId).not('finalized_revision', 'is', null).limit(1000),
    db.from('stages').select('points_snapshot').eq('id', stageId).single(),
    db.from('tournaments').select('record_streak_top').eq('id', tournamentId).single(),
    loadTournamentPoints(tournamentId),
  ]);
  const matches = unwrap(mRes, 'records.matches') as Array<{ id: string; group_id: string; game_number: number; finalized_revision: number; finalized_at: string | null }>;
  const snapshot = parsePointsSnapshot((unwrap(sRes, 'records.stage') as { points_snapshot: unknown }).points_snapshot);
  const config = snapshot ? snapshotToConfig(snapshot) : points.config;
  const streakTop = (unwrap(tRes, 'records.tournament') as { record_streak_top: number }).record_streak_top;
  if (matches.length === 0) return { games: [], rule: { placementPoints: [...config.placementPoints], killPoints: config.killPoints }, streakTop };
  const revs = unwrap(
    await db
      .from('result_revisions')
      .select('match_id, revision, rows')
      .in('match_id', matches.map((m) => m.id))
      .in('revision', [...new Set(matches.map((m) => m.finalized_revision))])
      .limit(5000),
    'records.revisions',
  ) as Array<{ match_id: string; revision: number; rows: Array<{ team_id: string; place: number | null; kills: number; absent: boolean }> }>;
  const byId = new Map(matches.map((m) => [m.id, m]));
  const games: RecordGame[] = [];
  for (const r of revs) {
    const m = byId.get(r.match_id);
    if (!m || m.finalized_revision !== r.revision) continue;
    games.push({
      matchId: m.id,
      groupId: m.group_id,
      gameNumber: m.game_number,
      finalizedAt: m.finalized_at ?? '1970-01-01T00:00:00Z',
      rows: r.rows.map((x) => ({ teamId: x.team_id, place: x.place, kills: x.kills, absent: x.absent })),
    });
  }
  return { games, rule: { placementPoints: [...config.placementPoints], killPoints: config.killPoints }, streakTop };
}

/** Пересчитать и сохранить рекорды стадии. Сбой не ломает публикацию — только лог. */
export async function recomputeStageRecords(tournamentId: string, stageId: string): Promise<Map<string, StageRecord>> {
  try {
    const { games, rule, streakTop } = await loadStageGames(tournamentId, stageId);
    const records = computeStageRecords(games, rule, streakTop);
    const db = getDb();
    const rows = [...records.values()].map((r) => ({
      tournament_id: tournamentId,
      stage_id: stageId,
      metric: r.metric,
      value: r.value,
      team_id: r.teamId,
      group_id: r.groupId,
      match_id: r.matchId,
      game_number: r.gameNumber,
      achieved_at: r.achievedAt,
      updated_at: new Date().toISOString(),
    }));
    if (rows.length) unwrap(await db.from('stage_records').upsert(rows, { onConflict: 'stage_id,metric' }), 'records.upsert');
    const gone = RECORD_METRICS.filter((m) => !records.has(m));
    if (gone.length) unwrap(await db.from('stage_records').delete().eq('tournament_id', tournamentId).eq('stage_id', stageId).in('metric', gone), 'records.delete');
    return records;
  } catch (error) {
    logger.error('records.recompute_failed', { tournamentId, stageId, error });
    return new Map();
  }
}

/** Рекорды, которые поставила опубликованная игра (для пометки «Новый рекорд стадии»). */
export async function newRecordsForMatch(tournamentId: string, stageId: string, matchId: string): Promise<{ records: StageRecord[]; streakTop: number }> {
  const { games, rule, streakTop } = await loadStageGames(tournamentId, stageId);
  return { records: recordsSetByMatch(games, matchId, rule, streakTop), streakTop };
}

export type TournamentRecord = { stageId: string; stageName: string; position: number; metric: StageRecord['metric']; value: number; teamName: string; teamTag: string; teamSlug: string | null; gameNumber: number | null; groupName: string | null };

/** Текущие рекорды всех стадий турнира (публичная страница, автопост). */
export async function listTournamentRecords(tournamentId: string): Promise<{ records: TournamentRecord[]; streakTop: number }> {
  const db = getDb();
  const [rRes, tRes] = await Promise.all([
    db
      .from('stage_records')
      .select('stage_id, metric, value, game_number, stages(name, position), teams(name, tag, slug), groups(name)')
      .eq('tournament_id', tournamentId)
      .limit(200),
    db.from('tournaments').select('record_streak_top').eq('id', tournamentId).single(),
  ]);
  const rows = unwrap(rRes, 'records.list') as unknown as Array<{
    stage_id: string;
    metric: StageRecord['metric'];
    value: number | string;
    game_number: number | null;
    stages: { name: string; position: number } | null;
    teams: { name: string; tag: string; slug: string | null } | null;
    groups: { name: string } | null;
  }>;
  const order: Record<string, number> = { team_kills_game: 0, team_points_game: 1, top_streak: 2 };
  return {
    streakTop: (unwrap(tRes, 'records.streak') as { record_streak_top: number }).record_streak_top,
    records: rows
      .map((r) => ({
        stageId: r.stage_id,
        stageName: r.stages?.name ?? 'Стадия',
        position: r.stages?.position ?? 0,
        metric: r.metric,
        value: Number(r.value),
        teamName: r.teams?.name ?? '—',
        teamTag: r.teams?.tag ?? '?',
        teamSlug: r.teams?.slug ?? null,
        gameNumber: r.game_number,
        groupName: r.groups?.name ?? null,
      }))
      .sort((a, b) => b.position - a.position || (order[a.metric] ?? 9) - (order[b.metric] ?? 9)),
  };
}
