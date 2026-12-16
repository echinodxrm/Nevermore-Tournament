import type { TableLayout } from '@/features/templates/table-template.schema';
import type { RenderRow } from '@/features/templates/table-renderer';

/**
 * Чистые функции редактора шаблона: привязка к направляющим и пример данных для превью.
 * Вынесены отдельно, чтобы покрыть тестами.
 */
export type SnapResult = { value: number; guide: number | null };

/** Ближайшая направляющая в пределах порога (в пикселях картинки). */
export function snap(value: number, guides: readonly number[], threshold: number): SnapResult {
  let best: SnapResult = { value, guide: null };
  let bestDist = threshold + 1;
  for (const g of guides) {
    const d = Math.abs(g - value);
    if (d <= threshold && d < bestDist) {
      best = { value: g, guide: g };
      bestDist = d;
    }
  }
  return best;
}

/** Вертикальные направляющие: края и центр картинки, края и центры колонок (кроме перетаскиваемой). */
export function verticalGuides(layout: TableLayout, width: number, exceptId: string | null): number[] {
  const out = [0, width / 2, width];
  for (const c of layout.columns) {
    if (c.id === exceptId) continue;
    out.push(c.x, c.x + c.width, c.x + c.width / 2);
  }
  for (const t of layout.texts) {
    if (t.id === exceptId) continue;
    out.push(t.x, t.x + t.width, t.x + t.width / 2);
  }
  return out;
}

export function horizontalGuides(layout: TableLayout, height: number, exceptId: string | null): number[] {
  const out = [0, height / 2, height, layout.rows.top, layout.rows.bottom];
  for (const t of layout.texts) if (t.id !== exceptId) out.push(t.y, t.y + t.size);
  return out;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Ровные отступы строк (при переходе в режим «каждая строка вручную»). */
export function evenOffsets(top: number, bottom: number, count: number): number[] {
  const step = (bottom - top) / count;
  return Array.from({ length: count }, (_, i) => Math.round(top + i * step));
}

const SAMPLE = [
  'TT PROJECT', 'AVALANCHE TEAM', 'EVIL INSIDE ESPORTS', 'STORM X ESPORTS', 'RAER', 'ROSCAR EU', 'INTERTEAM 05', 'MAJORKA', 'WINX', 'FAMM FATALL',
  'SPI4KI', '4 ФРИШКИ', 'SF TEAM', 'CHUPEPI', 'RENAISSANCE', 'ANML TEAM', 'ЛЕГИОН', 'XL ESPORTS', 'NO MERCY WARRIORS', 'ICE ESPORTS',
];

export function sampleRows(count: number): RenderRow[] {
  return Array.from({ length: count }, (_, i) => {
    const name = SAMPLE[i % SAMPLE.length] as string;
    const placePts = Math.max(0, 30 - i * 2);
    const elimPts = Math.max(0, 52 - i * 3);
    return {
      rank: i + 1,
      team: name,
      tag: name.replace(/[^A-ZА-Я0-9]/g, '').slice(0, 3) || 'T',
      logoKey: null,
      wwcd: i < 2 ? 2 - i : 0,
      placePts,
      elimPts,
      kills: elimPts,
      total: placePts + elimPts,
      games: 5,
      perGame: { 1: 20 - i, 2: 15 - (i % 7), 3: 12 - (i % 5), 4: 9, 5: i % 3 === 0 ? null : 6 },
    };
  });
}
