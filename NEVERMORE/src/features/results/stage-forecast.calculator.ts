/**
 * «Набрано сейчас / Прогноз к концу стадии». Чистая функция, одинаковая для сайта и панели.
 *
 * Прогноз = текущие очки + темп команды × оставшиеся игры группы. Темп сглаживается к среднему
 * группы (как будто команда сыграла ещё SHRINK игр «как все»): после одной игры случайный
 * топ-1 не уводит прогноз в космос, а к концу стадии влияние сглаживания исчезает.
 * Это ориентир для зрителей, а не гарантия: в таблице подписан как «прогноз».
 * Внутри группы все играют одни и те же игры, поэтому порядок прогноза совпадает с текущим;
 * ценность — в абсолютных очках (сравнение с отсечкой и с соседними группами).
 */
export const FORECAST_SHRINK_GAMES = 1;

export type ForecastInputRow = { teamId: string; total: number };

export type ForecastRow = {
  teamId: string;
  current: number;
  projected: number;
};

export type StageForecast = {
  gamesPlayed: number;
  gamesTotal: number;
  remaining: number;
  /** Стадия у группы доиграна: прогноз совпадает с текущими очками */
  final: boolean;
  rows: ForecastRow[];
};

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** rows — в порядке текущей таблицы (после тай-брейков). */
export function forecastStage(rows: readonly ForecastInputRow[], gamesPlayed: number, gamesTotal: number): StageForecast | null {
  const played = Math.max(0, Math.floor(gamesPlayed));
  const total = Math.max(played, Math.floor(gamesTotal));
  if (played === 0 || rows.length === 0) return null;
  const remaining = total - played;
  const groupMean = rows.reduce((n, r) => n + r.total, 0) / rows.length / played;
  return {
    gamesPlayed: played,
    gamesTotal: total,
    remaining,
    final: remaining === 0,
    rows: rows.map((r) => {
      const pace = (r.total + FORECAST_SHRINK_GAMES * groupMean) / (played + FORECAST_SHRINK_GAMES);
      return { teamId: r.teamId, current: r.total, projected: round1(r.total + pace * remaining) };
    }),
  };
}
