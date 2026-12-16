import type { PresetId, TableColumn, TableField, TableLayout, TableText, TextKey } from '@/features/templates/table-template.schema';

/**
 * Отрисовка таблицы-картинки. Один и тот же код рисует превью в браузере (<canvas>) и итоговый
 * PNG на сервере (@napi-rs/canvas): контекст и картинки передаёт вызывающий. Без зависимостей.
 */
export type Gradient = { addColorStop(offset: number, color: string): void };
export type RenderCtx<Img> = {
  font: string;
  fillStyle: string | Gradient;
  strokeStyle: string | Gradient;
  lineWidth: number;
  globalAlpha: number;
  textAlign: 'left' | 'right' | 'center' | 'start' | 'end';
  textBaseline: 'top' | 'hanging' | 'middle' | 'alphabetic' | 'ideographic' | 'bottom';
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  drawImage(image: Img, dx: number, dy: number, dw: number, dh: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): Gradient;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): Gradient;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  save(): void;
  restore(): void;
};

export type RenderRow = {
  rank: number;
  team: string;
  tag: string;
  logoKey: string | null;
  wwcd: number;
  placePts: number;
  elimPts: number;
  kills: number;
  total: number;
  games: number;
  perGame: Record<number, number | null>;
};

export type RenderTexts = Partial<Record<Exclude<TextKey, 'custom'>, string>>;

export type RenderInput<Img> = {
  ctx: RenderCtx<Img>;
  width: number;
  height: number;
  layout: TableLayout;
  background: Img | null;
  /** Логотипы по logoKey; нет логотипа — рисуется плашка с тегом. */
  logos: ReadonlyMap<string, { image: Img; width: number; height: number }>;
  rows: readonly RenderRow[];
  texts: RenderTexts;
  /** Имя семейства для canvas по ссылке шрифта ('inter' или id загруженного). */
  family: (ref: string) => string;
};

export type RenderOutcome = { drawn: number; skippedRanks: number[] };

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));

export function cellText(field: TableField, row: RenderRow): string {
  switch (field) {
    case 'rank':
      return String(row.rank).padStart(2, '0');
    case 'team':
      return row.team;
    case 'tag':
      return row.tag;
    case 'team_tag':
      return `[${row.tag}] ${row.team}`;
    case 'wwcd':
      return String(row.wwcd);
    case 'place_pts':
      return fmt(row.placePts);
    case 'elim_pts':
      return fmt(row.elimPts);
    case 'kills':
      return String(row.kills);
    case 'total':
      return fmt(row.total);
    case 'games':
      return String(row.games);
    case 'logo':
      return '';
    default: {
      const n = Number(field.slice('game_'.length));
      const v = row.perGame[n];
      return v === null || v === undefined ? '—' : fmt(v);
    }
  }
}

export function fontString(weight: number, size: number, family: string): string {
  return `${weight} ${Math.max(1, Math.round(size))}px "${family}", sans-serif`;
}

/**
 * Подгонка текста под ширину: уменьшаем кегль до 60 % от заданного, дальше — многоточие.
 * Возвращает итоговый кегль и текст.
 */
export function fitText<Img>(ctx: RenderCtx<Img>, text: string, maxWidth: number, size: number, weight: number, family: string): { size: number; text: string } {
  const min = Math.max(6, Math.floor(size * 0.6));
  for (let s = size; s >= min; s -= 1) {
    ctx.font = fontString(weight, s, family);
    if (ctx.measureText(text).width <= maxWidth) return { size: s, text };
  }
  ctx.font = fontString(weight, min, family);
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return { size: min, text: cut.length < text.length ? `${cut.trimEnd()}…` : cut };
}

/** Верх каждой строки и её высота. */
export function rowBoxes(layout: TableLayout): Array<{ top: number; height: number }> {
  const { top, bottom, count, offsets } = layout.rows;
  const even = (bottom - top) / count;
  return Array.from({ length: count }, (_, i) => {
    const y = offsets ? (offsets[i] as number) : top + i * even;
    const next = offsets ? (i + 1 < count ? (offsets[i + 1] as number) : bottom) : top + (i + 1) * even;
    return { top: y, height: Math.max(4, next - y) };
  });
}

function anchorX(c: { x: number; width: number; align: 'left' | 'center' | 'right' }): number {
  return c.align === 'left' ? c.x : c.align === 'right' ? c.x + c.width : c.x + c.width / 2;
}

function roundRect<Img>(ctx: RenderCtx<Img>, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function drawCell<Img>(input: RenderInput<Img>, col: TableColumn, row: RenderRow, box: { top: number; height: number }): void {
  const { ctx, layout } = input;
  const highlighted = row.rank <= layout.highlight.count;
  if (col.field === 'logo') {
    const side = Math.min(box.height * 0.78, col.width);
    const left = col.align === 'left' ? col.x : col.align === 'right' ? col.x + col.width - side : col.x + (col.width - side) / 2;
    const top = box.top + (box.height - side) / 2;
    const logo = row.logoKey ? input.logos.get(row.logoKey) : undefined;
    if (logo) {
      const k = Math.min(side / logo.width, side / logo.height);
      const w = logo.width * k;
      const h = logo.height * k;
      ctx.drawImage(logo.image, left + (side - w) / 2, top + (side - h) / 2, w, h);
    } else {
      // Нет логотипа — плашка с тегом в цвет колонки
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = col.color;
      roundRect(ctx, left, top, side, side, side * 0.2);
      ctx.fill();
      ctx.restore();
      const fit = fitText(ctx, row.tag.toUpperCase(), side * 0.86, Math.floor(side * 0.38), 900, input.family(col.font));
      ctx.font = fontString(900, fit.size, input.family(col.font));
      ctx.fillStyle = col.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fit.text, left + side / 2, top + side / 2);
    }
    return;
  }
  const raw = cellText(col.field, row);
  const text = col.uppercase ? raw.toUpperCase() : raw;
  const family = input.family(col.font);
  const fit = fitText(ctx, text, col.width, Math.min(col.size, Math.floor(box.height * 0.9)), col.weight, family);
  ctx.font = fontString(col.weight, fit.size, family);
  ctx.fillStyle = highlighted ? layout.highlight.color : col.color;
  ctx.textAlign = col.align;
  ctx.textBaseline = 'middle';
  ctx.fillText(fit.text, anchorX(col), box.top + box.height / 2 + fit.size * 0.04);
}

export function textValue(t: TableText, texts: RenderTexts): string {
  if (t.key === 'custom') return t.value ?? '';
  return t.value && t.value.trim() ? t.value : (texts[t.key] ?? '');
}

function drawText<Img>(input: RenderInput<Img>, t: TableText): void {
  const raw = textValue(t, input.texts);
  if (!raw) return;
  const text = t.uppercase ? raw.toUpperCase() : raw;
  const family = input.family(t.font);
  const fit = fitText(input.ctx, text, t.width, t.size, t.weight, family);
  input.ctx.font = fontString(t.weight, fit.size, family);
  input.ctx.fillStyle = t.color;
  input.ctx.textAlign = t.align;
  input.ctx.textBaseline = 'top';
  input.ctx.fillText(fit.text, anchorX(t), t.y);
}

export function renderTable<Img>(input: RenderInput<Img>): RenderOutcome {
  const { ctx, width, height, layout } = input;
  ctx.save();
  if (layout.preset) paintPreset(ctx, layout, width, height, input.family('inter'));
  else if (input.background) ctx.drawImage(input.background, 0, 0, width, height);
  else {
    ctx.fillStyle = '#151012';
    ctx.fillRect(0, 0, width, height);
  }
  const boxes = rowBoxes(layout);
  const ordered = [...input.rows].sort((a, b) => a.rank - b.rank);
  const fitting = ordered.slice(0, boxes.length);
  fitting.forEach((row, i) => {
    const box = boxes[i] as { top: number; height: number };
    for (const col of layout.columns) drawCell(input, col, row, box);
  });
  for (const t of layout.texts) drawText(input, t);
  ctx.restore();
  return { drawn: fitting.length, skippedRanks: ordered.slice(boxes.length).map((r) => r.rank) };
}

// ---------------------------------------------------------------------
// Готовые шаблоны: фон и сетку рисуем сами, организатор меняет тексты и акцент
// ---------------------------------------------------------------------

export const PRESET_SIZE = { width: 1080, height: 1350 } as const;

const PRESET_STYLE: Record<PresetId, { bgTop: string; bgBottom: string; row: string; rowAlt: string; text: string; muted: string }> = {
  nevermore: { bgTop: '#1C0A0C', bgBottom: '#07040A', row: '#FFFFFF', rowAlt: '#FFFFFF', text: '#FFFFFF', muted: '#C9B8BB' },
  ice: { bgTop: '#0A1A2C', bgBottom: '#03070E', row: '#BFE3FF', rowAlt: '#BFE3FF', text: '#F2FAFF', muted: '#9CB7CC' },
  gold: { bgTop: '#1E1607', bgBottom: '#0A0703', row: '#FFE7A8', rowAlt: '#FFE7A8', text: '#FFF8E6', muted: '#CDBB8E' },
};

export const PRESET_LABELS: Record<PresetId, string> = { nevermore: 'Nevermore — тёмно-красный', ice: 'Лёд — холодный синий', gold: 'Золото — финальный' };

const HEADER_LABELS: Partial<Record<TableField, string>> = {
  rank: '#',
  team: 'КОМАНДА',
  team_tag: 'КОМАНДА',
  tag: 'ТЕГ',
  wwcd: 'WWCD',
  place_pts: 'PLACE',
  elim_pts: 'ELIMS',
  kills: 'KILLS',
  total: 'TOTAL',
  games: 'ИГР',
};

function paintPreset<Img>(ctx: RenderCtx<Img>, layout: TableLayout, width: number, height: number, family: string): void {
  const preset = layout.preset;
  if (!preset) return;
  const s = PRESET_STYLE[preset.id];
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, s.bgTop);
  bg.addColorStop(1, s.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  // Свечение акцентом из-за заголовка
  const glow = ctx.createRadialGradient(width * 0.5, 120, 10, width * 0.5, 120, width * 0.7);
  glow.addColorStop(0, `${preset.accent}66`);
  glow.addColorStop(1, `${preset.accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height * 0.5);
  // Полоса-акцент под заголовком
  ctx.fillStyle = preset.accent;
  ctx.fillRect(width * 0.08, 236, width * 0.84, 4);

  const boxes = rowBoxes(layout);
  const left = 60;
  const right = width - 60;
  // Заголовки колонок
  const headTop = layout.rows.top - 46;
  ctx.textBaseline = 'middle';
  for (const col of layout.columns) {
    const label = col.field.startsWith('game_') ? `G${col.field.slice(5)}` : (HEADER_LABELS[col.field] ?? '');
    if (!label) continue;
    ctx.font = fontString(700, 22, family);
    ctx.fillStyle = s.muted;
    ctx.textAlign = col.align;
    ctx.fillText(label, anchorX(col), headTop + 20);
  }
  boxes.forEach((b, i) => {
    ctx.save();
    ctx.globalAlpha = i < layout.highlight.count ? 0.16 : i % 2 === 0 ? 0.07 : 0.04;
    ctx.fillStyle = i < layout.highlight.count ? preset.accent : s.row;
    roundRect(ctx, left, b.top + 3, right - left, b.height - 6, 14);
    ctx.fill();
    ctx.restore();
  });
}

/** Разметка готового шаблона: 1080×1350, заголовок, подзаголовок, до 20 строк. */
export function presetLayout(id: PresetId, accent: string, rowsCount: number): TableLayout {
  const s = PRESET_STYLE[id];
  const count = Math.min(20, Math.max(8, rowsCount));
  const top = 330;
  const bottom = 1290;
  const col = (cid: string, field: TableField, x: number, w: number, align: 'left' | 'center' | 'right', size: number, weight: 400 | 600 | 700 | 900, color: string) => ({
    id: cid,
    field,
    x,
    width: w,
    align,
    size,
    color,
    weight,
    font: 'inter' as const,
    uppercase: field === 'team',
  });
  return {
    version: 1,
    rows: { top, bottom, count, offsets: null },
    columns: [
      col('crank', 'rank', 80, 64, 'center', 30, 900, s.text),
      col('clogo', 'logo', 160, 56, 'center', 30, 700, accent),
      col('cteam', 'team', 236, 380, 'left', 30, 700, s.text),
      col('cwwcd', 'wwcd', 630, 90, 'center', 28, 600, s.muted),
      col('cplace', 'place_pts', 730, 100, 'center', 28, 600, s.muted),
      col('celims', 'elim_pts', 840, 100, 'center', 28, 600, s.muted),
      col('ctotal', 'total', 945, 80, 'right', 34, 900, s.text),
    ],
    texts: [
      { id: 'ttitle', key: 'title', value: null, x: 60, y: 92, width: 960, size: 72, color: s.text, weight: 900, font: 'inter', align: 'center', uppercase: true },
      { id: 'tsub', key: 'subtitle', value: 'RESULTS LEADERBOARD', x: 60, y: 186, width: 960, size: 30, color: accent, weight: 700, font: 'inter', align: 'center', uppercase: true },
    ],
    highlight: { count: 3, color: s.text },
    preset: { id, accent },
  };
}
