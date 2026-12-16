/**
 * Рейтинг команд (D): очки и киллы по опубликованным играм — очки по правилу каждой стадии
 * (снимок очков), как в таблицах турниров. Сортировка: очки, киллы, WWCD, меньше игр.
 * Равные по всем показателям делят место. Месяц — по Москве. Чистый модуль.
 */

export type RatingRow = { teamId: string; place: number | null; kills: number; absent: boolean };
export type RatingGame = { stageId: string; isFinal: boolean; playedAt: string; rows: RatingRow[] };
export type RatingRule = { placementPoints: readonly number[]; killPoints: number };

export type RatingEntry = { rank: number; teamId: string; points: number; kills: number; games: number; wwcd: number; top3: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeRating(games: readonly RatingGame[], rules: ReadonlyMap<string, RatingRule>, opts: { finalsOnly: boolean; from?: Date; to?: Date }): RatingEntry[] {
  const acc = new Map<string, Omit<RatingEntry, 'rank'>>();
  for (const g of games) {
    if (opts.finalsOnly && !g.isFinal) continue;
    const at = new Date(g.playedAt).getTime();
    if (opts.from && at < opts.from.getTime()) continue;
    if (opts.to && at >= opts.to.getTime()) continue;
    const rule = rules.get(g.stageId);
    if (!rule) continue;
    for (const r of g.rows) {
      if (r.absent) continue;
      const e = acc.get(r.teamId) ?? { teamId: r.teamId, points: 0, kills: 0, games: 0, wwcd: 0, top3: 0 };
      const pp = r.place !== null && r.place >= 1 ? (rule.placementPoints[r.place - 1] ?? 0) : 0;
      e.points = round2(e.points + pp + r.kills * rule.killPoints);
      e.kills += r.kills;
      e.games += 1;
      if (r.place === 1) e.wwcd += 1;
      if (r.place !== null && r.place >= 1 && r.place <= 3) e.top3 += 1;
      acc.set(r.teamId, e);
    }
  }
  const sorted = [...acc.values()].sort((a, b) => b.points - a.points || b.kills - a.kills || b.wwcd - a.wwcd || a.games - b.games || a.teamId.localeCompare(b.teamId));
  const out: RatingEntry[] = [];
  sorted.forEach((e, i) => {
    const prev = out[i - 1];
    const tie = prev && prev.points === e.points && prev.kills === e.kills && prev.wwcd === e.wwcd && prev.games === e.games;
    out.push({ ...e, rank: tie && prev ? prev.rank : i + 1 });
  });
  return out;
}

/** Границы календарного месяца по Москве (UTC+3 круглый год): [from, to). month — 'YYYY-MM'. */
export function mskMonthRange(month: string): { from: Date; to: Date } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new Error('bad month');
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  return { from: new Date(Date.UTC(y, mo, 1) - 3 * 3600_000), to: new Date(Date.UTC(y, mo + 1, 1) - 3 * 3600_000) };
}

export function mskMonthOf(date: Date): string {
  const msk = new Date(date.getTime() + 3 * 3600_000);
  return `${msk.getUTCFullYear()}-${String(msk.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${MONTHS[m - 1] ?? ''} ${y}`;
}
