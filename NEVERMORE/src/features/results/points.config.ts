import { z } from 'zod';

/**
 * Очки и тай-брейки (5C). Чистый модуль без Next/Supabase: используется сайтом, ботом и тестами.
 *
 * placementPoints[i] — очки за (i + 1)-е место; места дальше конца массива дают 0.
 * Дефолт ТЗ: 1 → 10, 2 → 6, 3 → 5, 4 → 4, 5 → 3, 6 → 2, 7–9 → 1, 10+ → 0, килл = 1 очко.
 */
export const TIEBREAK_CRITERIA = ['total', 'wwcd', 'placement_points', 'kills', 'last_game_place', 'manual'] as const;
export type TiebreakCriterion = (typeof TIEBREAK_CRITERIA)[number];

export type PointsConfig = {
  placementPoints: number[];
  killPoints: number;
  tiebreakOrder: TiebreakCriterion[];
};

export const DEFAULT_PLACEMENT_POINTS: readonly number[] = [10, 6, 5, 4, 3, 2, 1, 1, 1];
export const DEFAULT_KILL_POINTS = 1;
export const DEFAULT_TIEBREAK_ORDER: readonly TiebreakCriterion[] = TIEBREAK_CRITERIA;

export const DEFAULT_POINTS_CONFIG: PointsConfig = {
  placementPoints: [...DEFAULT_PLACEMENT_POINTS],
  killPoints: DEFAULT_KILL_POINTS,
  tiebreakOrder: [...DEFAULT_TIEBREAK_ORDER],
};

export const TIEBREAK_LABELS: Record<TiebreakCriterion, string> = {
  total: 'TOTAL',
  wwcd: 'WWCD',
  placement_points: 'очки за места',
  kills: 'ELIMS',
  last_game_place: 'лучшее место в последней игре',
  manual: 'решение судьи',
};

export const MAX_PLACES = 100;
export const MAX_PLACE_POINTS = 1000;

/** «TOTAL → WWCD → очки за места → …» — подпись рядом с таблицей. */
export function describeTiebreakOrder(order: readonly TiebreakCriterion[]): string {
  return order.map((c) => TIEBREAK_LABELS[c]).join(' → ');
}

/** «1 — 10 · 2 — 6 · … · 7–9 — 1 · 10+ — 0»: подряд идущие одинаковые значения сворачиваются. */
export function describePlacementPoints(points: readonly number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < points.length) {
    let j = i;
    while (j + 1 < points.length && points[j + 1] === points[i]) j += 1;
    const label = i === j ? `${i + 1}` : `${i + 1}–${j + 1}`;
    parts.push(`${label} — ${points[i]}`);
    i = j + 1;
  }
  parts.push(`${points.length + 1}+ — 0`);
  return parts.join(' · ');
}

/** Ввод «10, 6, 5, 4» или «10 6 5 4». Хвостовые нули отбрасываются (места дальше массива и так дают 0). */
export function parsePlacementPoints(input: string): { ok: true; value: number[] } | { ok: false; error: string } {
  const tokens = input
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: 'Укажите очки хотя бы за 1 место' };
  if (tokens.length > MAX_PLACES) return { ok: false, error: `Не больше ${MAX_PLACES} мест` };
  const values: number[] = [];
  for (const token of tokens) {
    if (!/^\d{1,4}$/.test(token)) return { ok: false, error: `«${token.slice(0, 12)}» — не целое неотрицательное число` };
    const n = Number(token);
    if (n > MAX_PLACE_POINTS) return { ok: false, error: `Не больше ${MAX_PLACE_POINTS} очков за место` };
    values.push(n);
  }
  while (values.length > 1 && values[values.length - 1] === 0) values.pop();
  return { ok: true, value: values };
}

/** Порядок тай-брейков: TOTAL первым, без повторов, только известные критерии. */
export function normalizeTiebreakOrder(input: readonly string[]): TiebreakCriterion[] | null {
  const seen = new Set<string>();
  const out: TiebreakCriterion[] = [];
  for (const raw of input) {
    if (!(TIEBREAK_CRITERIA as readonly string[]).includes(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw as TiebreakCriterion);
  }
  if (out[0] !== 'total') return null;
  return out;
}

/** Итоговые настройки турнира: собственные значения или глобальный шаблон, если не заданы. */
export function resolvePointsConfig(
  tournament: { placementPoints: number[] | null; killPoints: number | null; tiebreakOrder: readonly string[] | null },
  globalTemplate: { placementPoints: number[]; killPoints: number } | null,
): PointsConfig {
  const base = globalTemplate ?? { placementPoints: [...DEFAULT_PLACEMENT_POINTS], killPoints: DEFAULT_KILL_POINTS };
  return {
    placementPoints: tournament.placementPoints && tournament.placementPoints.length > 0 ? [...tournament.placementPoints] : [...base.placementPoints],
    killPoints: tournament.killPoints ?? base.killPoints,
    tiebreakOrder: normalizeTiebreakOrder(tournament.tiebreakOrder ?? []) ?? [...DEFAULT_TIEBREAK_ORDER],
  };
}

/** Снимок очков стадии (points_snapshot): копия настроек на момент старта стадии. */
export const pointsSnapshotSchema = z.object({
  version: z.literal(1),
  placementPoints: z.array(z.number().int().min(0).max(MAX_PLACE_POINTS)).min(1).max(MAX_PLACES),
  killPoints: z.number().min(0).max(100),
  tiebreakOrder: z.array(z.enum(TIEBREAK_CRITERIA)).min(1).max(TIEBREAK_CRITERIA.length),
  templateName: z.string().max(60).nullable(),
  takenAt: z.string().datetime({ offset: true }),
});
export type PointsSnapshot = z.infer<typeof pointsSnapshotSchema>;

export function buildPointsSnapshot(config: PointsConfig, templateName: string | null, now: Date = new Date()): PointsSnapshot {
  return {
    version: 1,
    placementPoints: [...config.placementPoints],
    killPoints: config.killPoints,
    tiebreakOrder: [...config.tiebreakOrder],
    templateName,
    takenAt: now.toISOString(),
  };
}

/** Снимок из БД (jsonb). Повреждённый снимок не используется молча — вызывающий видит null. */
export function parsePointsSnapshot(value: unknown): PointsSnapshot | null {
  const parsed = pointsSnapshotSchema.safeParse(value);
  if (!parsed.success) return null;
  const order = normalizeTiebreakOrder(parsed.data.tiebreakOrder);
  return order ? { ...parsed.data, tiebreakOrder: order } : null;
}

export function snapshotToConfig(snapshot: PointsSnapshot): PointsConfig {
  return { placementPoints: [...snapshot.placementPoints], killPoints: snapshot.killPoints, tiebreakOrder: [...snapshot.tiebreakOrder] };
}
