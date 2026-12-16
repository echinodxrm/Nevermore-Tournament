/**
 * Статистика и надёжность команды по опубликованным играм. Чистые функции — покрыты тестами.
 *
 * Надёжность — доля игр, в которых команда вышла в лобби:
 *   сыграно / (сыграно + пропущено игр + 4 × неявок на стадию)
 * Неявка на стадию (не ответила на приглашение) весит как пропуск целой группы (~4 игры),
 * вежливый отказ («не сможем сыграть») надёжность не снижает. Показывается от 4 событий —
 * по одной-двум играм выводы делать рано.
 */
export type TeamGame = { place: number | null; kills: number; absent: boolean; isFinal: boolean; tournamentId: string };

export type TeamStats = {
  games: number;
  wwcd: number;
  top3: number;
  avgPlace: number | null;
  bestPlace: number | null;
  kills: number;
  killsPerGame: number | null;
  tournaments: number;
  finals: number;
  reliability: { score: number | null; played: number; missedGames: number; noShows: number; declined: number; tone: 'ok' | 'warn' | 'danger' | 'muted' };
};

export const NO_SHOW_WEIGHT = 4;
export const RELIABILITY_MIN_EVENTS = 4;

export function computeTeamStats(games: readonly TeamGame[], qualifications: { noShows: number; declined: number }): TeamStats {
  const played = games.filter((g) => !g.absent && g.place !== null);
  const missedGames = games.length - played.length;
  const places = played.map((g) => g.place as number);
  const kills = played.reduce((n, g) => n + g.kills, 0);
  const events = played.length + missedGames + qualifications.noShows;
  const denom = played.length + missedGames + NO_SHOW_WEIGHT * qualifications.noShows;
  const score = events >= RELIABILITY_MIN_EVENTS && denom > 0 ? Math.round((played.length / denom) * 100) : null;
  return {
    games: played.length,
    wwcd: places.filter((p) => p === 1).length,
    top3: places.filter((p) => p <= 3).length,
    avgPlace: places.length ? Math.round((places.reduce((a, b) => a + b, 0) / places.length) * 10) / 10 : null,
    bestPlace: places.length ? Math.min(...places) : null,
    kills,
    killsPerGame: played.length ? Math.round((kills / played.length) * 10) / 10 : null,
    tournaments: new Set(games.map((g) => g.tournamentId)).size,
    finals: new Set(played.filter((g) => g.isFinal).map((g) => g.tournamentId)).size,
    reliability: {
      score,
      played: played.length,
      missedGames,
      noShows: qualifications.noShows,
      declined: qualifications.declined,
      tone: score === null ? 'muted' : score >= 90 ? 'ok' : score >= 70 ? 'warn' : 'danger',
    },
  };
}
