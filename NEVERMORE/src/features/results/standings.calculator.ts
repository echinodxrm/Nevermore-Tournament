import type { PointsConfig, TiebreakCriterion } from '@/features/results/points.config';

/**
 * Расчёт итоговой таблицы группы (5C). Чистая функция: одинаковый результат на сайте,
 * в боте и в тестах. Порядок строк задаётся цепочкой тай-брейков турнира; если команды
 * совпали по всей цепочке, строки помечаются `tieUnresolved` — это видно судье.
 */
export type GameResultRow = { teamId: string; place: number | null; kills: number; absent: boolean };
export type GameResults = { gameNumber: number; rows: GameResultRow[] };

export type StandingGameCell = { place: number | null; kills: number; points: number; absent: boolean };

export type StandingRow = {
  teamId: string;
  rank: number;
  games: number;
  wwcd: number;
  placementPoints: number;
  kills: number;
  elimPoints: number;
  total: number;
  bestPlace: number | null;
  lastGamePlace: number | null;
  perGame: Record<number, StandingGameCell>;
  /** Совпала с соседней строкой по всей цепочке тай-брейков: нужно решение судьи. */
  tieUnresolved: boolean;
};

/** tieGroups — группы команд (по id, в текущем порядке), совпавших по всей цепочке тай-брейков. */
export type Standings = { rows: StandingRow[]; lastGameNumber: number | null; hasUnresolvedTies: boolean; tieGroups: string[][] };

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function placementPointsFor(place: number | null, placementPoints: readonly number[]): number {
  if (place === null || place < 1) return 0;
  return placementPoints[place - 1] ?? 0;
}

export function gamePoints(row: GameResultRow, config: Pick<PointsConfig, 'placementPoints' | 'killPoints'>): number {
  if (row.absent) return 0;
  return round2(placementPointsFor(row.place, config.placementPoints) + row.kills * config.killPoints);
}

type Acc = Omit<StandingRow, 'rank' | 'tieUnresolved'> & { order: number; manualIndex: number };

function compareBy(criterion: TiebreakCriterion, a: Acc, b: Acc): number {
  switch (criterion) {
    case 'total':
      return b.total - a.total;
    case 'wwcd':
      return b.wwcd - a.wwcd;
    case 'placement_points':
      return b.placementPoints - a.placementPoints;
    case 'kills':
      return b.elimPoints - a.elimPoints || b.kills - a.kills;
    case 'last_game_place':
      return (a.lastGamePlace ?? Number.POSITIVE_INFINITY) - (b.lastGamePlace ?? Number.POSITIVE_INFINITY);
    case 'manual':
      return a.manualIndex - b.manualIndex;
  }
}

function compareChain(order: readonly TiebreakCriterion[], a: Acc, b: Acc): number {
  for (const criterion of order) {
    const d = compareBy(criterion, a, b);
    if (d !== 0 && !Number.isNaN(d)) return d;
  }
  return 0;
}

/**
 * @param teamIds   команды таблицы в порядке слотов (порядок — последний устойчивый критерий)
 * @param games     результаты игр (только те, что должны попасть в таблицу)
 * @param manualOrder ручной порядок судьи для ничьих (id команд, первые выше)
 */
export function computeStandings(
  teamIds: readonly string[],
  games: readonly GameResults[],
  config: PointsConfig,
  manualOrder: readonly string[] = [],
): Standings {
  const sortedGames = [...games].sort((a, b) => a.gameNumber - b.gameNumber);
  const lastGameNumber = sortedGames.length > 0 ? (sortedGames[sortedGames.length - 1] as GameResults).gameNumber : null;
  const manualIndex = new Map(manualOrder.map((id, i) => [id, i]));

  const accs = new Map<string, Acc>();
  const ensure = (teamId: string): Acc => {
    let acc = accs.get(teamId);
    if (!acc) {
      acc = {
        teamId,
        games: 0,
        wwcd: 0,
        placementPoints: 0,
        kills: 0,
        elimPoints: 0,
        total: 0,
        bestPlace: null,
        lastGamePlace: null,
        perGame: {},
        order: accs.size,
        manualIndex: manualIndex.get(teamId) ?? Number.POSITIVE_INFINITY,
      };
      accs.set(teamId, acc);
    }
    return acc;
  };
  for (const id of teamIds) ensure(id);

  for (const game of sortedGames) {
    for (const row of game.rows) {
      const acc = ensure(row.teamId);
      const placePts = row.absent ? 0 : placementPointsFor(row.place, config.placementPoints);
      const elim = row.absent ? 0 : round2(row.kills * config.killPoints);
      acc.perGame[game.gameNumber] = { place: row.absent ? null : row.place, kills: row.absent ? 0 : row.kills, points: round2(placePts + elim), absent: row.absent };
      if (row.absent) continue;
      acc.games += 1;
      if (row.place === 1) acc.wwcd += 1;
      acc.placementPoints = round2(acc.placementPoints + placePts);
      acc.kills += row.kills;
      acc.elimPoints = round2(acc.elimPoints + elim);
      acc.total = round2(acc.placementPoints + acc.elimPoints);
      if (row.place !== null && (acc.bestPlace === null || row.place < acc.bestPlace)) acc.bestPlace = row.place;
    }
  }
  if (lastGameNumber !== null) {
    for (const acc of accs.values()) {
      const cell = acc.perGame[lastGameNumber];
      acc.lastGamePlace = cell && !cell.absent ? cell.place : null;
    }
  }

  const list = [...accs.values()].sort((a, b) => compareChain(config.tiebreakOrder, a, b) || a.order - b.order);
  const tied = new Set<number>();
  const tieGroups: string[][] = [];
  let run: string[] = [];
  for (let i = 0; i + 1 < list.length; i += 1) {
    const a = list[i] as Acc;
    const b = list[i + 1] as Acc;
    // Ничья имеет смысл, только если команды вообще играли
    if ((a.games > 0 || b.games > 0) && compareChain(config.tiebreakOrder, a, b) === 0) {
      tied.add(i);
      tied.add(i + 1);
      if (run.length === 0) run.push(a.teamId);
      run.push(b.teamId);
    } else if (run.length > 0) {
      tieGroups.push(run);
      run = [];
    }
  }
  if (run.length > 0) tieGroups.push(run);
  const rows: StandingRow[] = list.map((acc, i) => {
    const { order: _order, manualIndex: _manual, ...rest } = acc;
    return { ...rest, rank: i + 1, tieUnresolved: tied.has(i) };
  });
  return { rows, lastGameNumber, hasUnresolvedTies: tied.size > 0, tieGroups };
}
