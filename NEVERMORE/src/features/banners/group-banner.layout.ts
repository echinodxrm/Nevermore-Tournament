/**
 * Раскладка баннера группы (B, «Баннер группы»): сетка слотов под число команд.
 * Чистый модуль — проверяется тестами без canvas.
 */

export const BANNER_WIDTH = 1920;
export const BANNER_HEIGHT = 1080;

export type Rect = { x: number; y: number; w: number; h: number };

export type BannerGrid = { columns: number; rows: number; cells: Rect[] };

/** Область сетки: под шапкой и над подвалом. */
export const GRID_AREA: Rect = { x: 96, y: 330, w: BANNER_WIDTH - 192, h: 640 };

/**
 * Колонки подбираются так, чтобы плитка была не уже 380 px и не выше 150 px:
 * 18 команд → 3×6, 16 → 4×4, 25 → 5×5, 12 → 3×4, 6 → 2×3.
 */
export function bannerGrid(count: number, area: Rect = GRID_AREA, gap = 18): BannerGrid {
  const n = Math.max(1, Math.min(count, 32));
  let best: { columns: number; rows: number; score: number } | null = null;
  for (let columns = 1; columns <= 6; columns += 1) {
    const rows = Math.ceil(n / columns);
    const w = (area.w - gap * (columns - 1)) / columns;
    const h = (area.h - gap * (rows - 1)) / rows;
    if (w < 300 || h < 52) continue;
    // Чем ближе плитка к пропорции 4:1 и чем меньше пустых мест — тем лучше
    const ratio = w / Math.min(h, 150);
    const score = Math.abs(Math.log(ratio / 4)) + ((columns * rows - n) / n) * 0.8;
    if (!best || score < best.score) best = { columns, rows, score };
  }
  const columns = best?.columns ?? 3;
  const rows = best?.rows ?? Math.ceil(n / 3);
  const w = (area.w - gap * (columns - 1)) / columns;
  const h = Math.min((area.h - gap * (rows - 1)) / rows, 150);
  const usedH = h * rows + gap * (rows - 1);
  const top = area.y + (area.h - usedH) / 2;
  const cells: Rect[] = [];
  // Порядок слотов — по колонкам (1–6 в первой колонке), как в списке команд
  for (let i = 0; i < n; i += 1) {
    const col = Math.floor(i / rows);
    const row = i % rows;
    cells.push({ x: Math.round(area.x + col * (w + gap)), y: Math.round(top + row * (h + gap)), w: Math.round(w), h: Math.round(h) });
  }
  return { columns, rows, cells };
}

/** Обрезка подписи под ширину: measure — функция ширины текста (canvas или тест). */
export function fitText(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${text.slice(0, mid).trimEnd()}…`) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : '…';
}
