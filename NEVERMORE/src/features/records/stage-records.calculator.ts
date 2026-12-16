/**
 * Рекорды стадии (C, K15): считаются заново из опубликованных игр стадии в порядке
 * публикации, поэтому откат или правка результата не ломают рекорды. Новый рекорд —
 * только при строгом превышении: при равенстве рекорд остаётся за тем, кто был первым.
 * Только внутри одного турнира и одной стадии. Чистый модуль.
 */

export type RecordMetric = 'team_kills_game' | 'team_points_game' | 'top_streak';
export const RECORD_METRICS: readonly RecordMetric[] = ['team_kills_game', 'team_points_game', 'top_streak'];

export type RecordGameRow = { teamId: string; place: number | null; kills: number; absent: boolean };
export type RecordGame = { matchId: string; groupId: string; gameNumber: number; finalizedAt: string; rows: RecordGameRow[] };
export type PointsRule = { placementPoints: readonly number[]; killPoints: number };

export type StageRecord = { metric: RecordMetric; value: number; teamId: string; matchId: string; groupId: string; gameNumber: number; achievedAt: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function rowPoints(row: RecordGameRow, rule: PointsRule): number {
  if (row.absent) return 0;
  const pp = row.place !== null && row.place >= 1 ? (rule.placementPoints[row.place - 1] ?? 0) : 0;
  return round2(pp + row.kills * rule.killPoints);
}

function orderGames(games: readonly RecordGame[]): RecordGame[] {
  return [...games].sort((a, b) => a.finalizedAt.localeCompare(b.finalizedAt) || a.gameNumber - b.gameNumber || a.matchId.localeCompare(b.matchId));
}

export function computeStageRecords(games: readonly RecordGame[], rule: PointsRule, streakTop: number): Map<RecordMetric, StageRecord> {
  const out = new Map<RecordMetric, StageRecord>();
  const consider = (metric: RecordMetric, value: number, teamId: string, g: RecordGame) => {
    const cur = out.get(metric);
    if (value <= 0) return;
    if (!cur || value > cur.value) out.set(metric, { metric, value, teamId, matchId: g.matchId, groupId: g.groupId, gameNumber: g.gameNumber, achievedAt: g.finalizedAt });
  };
  const streak = new Map<string, number>();
  for (const g of orderGames(games)) {
    // Внутри игры — по месту, чтобы при равенстве киллов первым был тот, кто выше
    const rows = [...g.rows].sort((a, b) => (a.place ?? 999) - (b.place ?? 999));
    for (const r of rows) {
      if (r.absent) {
        streak.set(r.teamId, 0);
        continue;
      }
      consider('team_kills_game', r.kills, r.teamId, g);
      consider('team_points_game', rowPoints(r, rule), r.teamId, g);
      const inTop = r.place !== null && r.place >= 1 && r.place <= streakTop;
      const s = inTop ? (streak.get(r.teamId) ?? 0) + 1 : 0;
      streak.set(r.teamId, s);
      // Серия из одной игры — не рекорд
      if (s >= 2) consider('top_streak', s, r.teamId, g);
    }
  }
  return out;
}

/**
 * Какие рекорды поставила эта игра: держатель — эта игра, и до неё у метрики уже было значение
 * (первая игра стадии не «бьёт рекорд»).
 */
export function recordsSetByMatch(games: readonly RecordGame[], matchId: string, rule: PointsRule, streakTop: number): StageRecord[] {
  const all = computeStageRecords(games, rule, streakTop);
  const target = games.find((g) => g.matchId === matchId);
  if (!target) return [];
  const before = computeStageRecords(
    games.filter((g) => g.matchId !== matchId && orderGames([g, target])[0] === g),
    rule,
    streakTop,
  );
  return [...all.values()].filter((r) => r.matchId === matchId && before.has(r.metric));
}

export function formatRecordValue(r: Pick<StageRecord, 'metric' | 'value'>, streakTop: number): string {
  const n = Number.isInteger(r.value) ? String(r.value) : r.value.toFixed(1).replace(/\.0$/, '');
  if (r.metric === 'team_kills_game') return `${n} ${plural(r.value, 'килл', 'килла', 'киллов')} за игру`;
  if (r.metric === 'team_points_game') return `${n} pts за игру`;
  return `${n} ${plural(r.value, 'игра', 'игры', 'игр')} подряд в топ-${streakTop}`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(Math.trunc(n)) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
