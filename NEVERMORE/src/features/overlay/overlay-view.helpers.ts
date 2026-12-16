/**
 * Оверлей OBS: разбор параметров ссылки и подсветка изменений между опросами.
 * Чистый модуль без импортов проекта — покрыт тестами.
 */

export type OverlayView = 'table' | 'top' | 'ticker';

export type OverlayOptions = { view: OverlayView; rows: number; showLogos: boolean; title: boolean };

const ROW_LIMITS: Record<OverlayView, { def: number; max: number }> = {
  table: { def: 16, max: 25 },
  top: { def: 5, max: 10 },
  ticker: { def: 25, max: 25 },
};

type Params = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export function parseOverlayOptions(params: Params): OverlayOptions {
  const rawView = first(params.view);
  const view: OverlayView = rawView === 'top' || rawView === 'ticker' ? rawView : 'table';
  const limits = ROW_LIMITS[view];
  const n = Number.parseInt(first(params.rows) ?? '', 10);
  const rows = Number.isFinite(n) && n > 0 ? Math.min(n, limits.max) : limits.def;
  return { view, rows, showLogos: first(params.logos) !== '0', title: first(params.title) !== '0' };
}

export type OverlayRow = { teamId: string; rank: number; name: string; tag: string; logoUrl: string | null; total: number; kills: number; wwcd: number; games: number };

/** Ответ /api/public/overlay/:groupId */
export type OverlayData = {
  tournament: { title: string; slug: string };
  stage: { name: string; isFinal: boolean };
  group: { id: string; name: string };
  gamesPublished: number;
  gamesTotal: number;
  rows: OverlayRow[];
  generatedAt: string;
};

export type RowChange = { delta: number; totalChanged: boolean };

/**
 * Изменения между двумя ответами: delta > 0 — команда поднялась на столько мест.
 * Без прошлого ответа изменений нет (первый показ не мигает).
 */
export function diffRows(prev: readonly OverlayRow[] | null, next: readonly OverlayRow[]): Map<string, RowChange> {
  const out = new Map<string, RowChange>();
  if (!prev) return out;
  const before = new Map(prev.map((r) => [r.teamId, r]));
  for (const r of next) {
    const p = before.get(r.teamId);
    if (!p) continue;
    const delta = p.rank - r.rank;
    const totalChanged = p.total !== r.total;
    if (delta !== 0 || totalChanged) out.set(r.teamId, { delta, totalChanged });
  }
  return out;
}

export function formatPoints(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

export const OVERLAY_POLL_MS = 15_000;
