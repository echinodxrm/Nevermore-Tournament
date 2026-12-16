import { z } from 'zod';

/**
 * Разметка шаблона таблицы-картинки. Координаты — в пикселях исходной картинки шаблона.
 * Режимы: «свой дизайн» (сетка нарисована на фоне организатора, мы только вписываем данные)
 * и «готовый шаблон» (фон и сетку рисуем мы, организатор меняет тексты и цвета).
 */
export const TABLE_FIELDS = [
  'rank',
  'logo',
  'team',
  'tag',
  'team_tag',
  'wwcd',
  'place_pts',
  'elim_pts',
  'kills',
  'total',
  'games',
  'game_1',
  'game_2',
  'game_3',
  'game_4',
  'game_5',
  'game_6',
  'game_7',
  'game_8',
  'game_9',
  'game_10',
] as const;
export type TableField = (typeof TABLE_FIELDS)[number];

export const FIELD_LABELS: Record<TableField, string> = {
  rank: 'Место',
  logo: 'Логотип',
  team: 'Название',
  tag: 'Тег',
  team_tag: 'Тег + название',
  wwcd: 'WWCD',
  place_pts: 'Очки за места',
  elim_pts: 'Очки за киллы',
  kills: 'Киллы',
  total: 'Итого',
  games: 'Сыграно игр',
  game_1: 'Игра 1',
  game_2: 'Игра 2',
  game_3: 'Игра 3',
  game_4: 'Игра 4',
  game_5: 'Игра 5',
  game_6: 'Игра 6',
  game_7: 'Игра 7',
  game_8: 'Игра 8',
  game_9: 'Игра 9',
  game_10: 'Игра 10',
};

export const TEXT_KEYS = ['title', 'subtitle', 'stage', 'group', 'date', 'custom'] as const;
export type TextKey = (typeof TEXT_KEYS)[number];
export const TEXT_LABELS: Record<TextKey, string> = {
  title: 'Название турнира',
  subtitle: 'Подзаголовок',
  stage: 'Стадия',
  group: 'Группа',
  date: 'Дата',
  custom: 'Свой текст',
};

export const PRESET_IDS = ['nevermore', 'ice', 'gold'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'цвет #RRGGBB');
const weight = z.union([z.literal(400), z.literal(600), z.literal(700), z.literal(900)]);
/** 'inter' — встроенный шрифт; иначе id загруженного шрифта организатора. */
const fontRef = z.union([z.literal('inter'), z.string().uuid()]);
const align = z.enum(['left', 'center', 'right']);
const coord = z.number().finite().min(0).max(4096);

export const columnSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{4,12}$/),
  field: z.enum(TABLE_FIELDS),
  x: coord,
  width: z.number().finite().min(4).max(4096),
  align,
  size: z.number().int().min(6).max(200),
  color,
  weight,
  font: fontRef,
  uppercase: z.boolean(),
});
export type TableColumn = z.infer<typeof columnSchema>;

export const textSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{4,12}$/),
  key: z.enum(TEXT_KEYS),
  /** Для «Свой текст» — сам текст; для остальных — замена подставляемого значения (пусто = авто). */
  value: z.string().max(120).nullable(),
  x: coord,
  y: coord,
  width: z.number().finite().min(10).max(4096),
  size: z.number().int().min(6).max(300),
  color,
  weight,
  font: fontRef,
  align,
  uppercase: z.boolean(),
});
export type TableText = z.infer<typeof textSchema>;

export const layoutSchema = z
  .object({
    version: z.literal(1),
    rows: z.object({
      top: coord,
      bottom: coord,
      count: z.number().int().min(1).max(40),
      /** Ручные отступы строк (верх каждой строки). null — строки ровные между top и bottom. */
      offsets: z.array(coord).max(40).nullable(),
    }),
    columns: z.array(columnSchema).min(1).max(24),
    texts: z.array(textSchema).max(12),
    /** Подсветка первых мест цветом (0 — без подсветки). */
    highlight: z.object({ count: z.number().int().min(0).max(3), color }),
    /** Только для готовых шаблонов. */
    preset: z.object({ id: z.enum(PRESET_IDS), accent: color }).nullable(),
  })
  .refine((l) => l.rows.bottom > l.rows.top + l.rows.count * 4, { message: 'Строки: низ должен быть ниже верха', path: ['rows'] })
  .refine((l) => l.rows.offsets === null || l.rows.offsets.length === l.rows.count, { message: 'Число отступов не совпадает с числом строк', path: ['rows', 'offsets'] });
export type TableLayout = z.infer<typeof layoutSchema>;

/** Разметка должна помещаться в картинку шаблона. */
export function layoutFitsImage(layout: TableLayout, width: number, height: number): string | null {
  if (layout.rows.bottom > height) return 'Строки выходят за низ картинки';
  for (const c of layout.columns) if (c.x + c.width > width + 1) return `Колонка «${c.field}» выходит за правый край`;
  for (const t of layout.texts) if (t.x + t.width > width + 1 || t.y > height) return `Текст «${t.key}» выходит за картинку`;
  return null;
}

/** Шрифты, на которые ссылается разметка (для проверки владельца и загрузки перед отрисовкой). */
export function layoutFontIds(layout: TableLayout): string[] {
  const ids = new Set<string>();
  for (const c of layout.columns) if (c.font !== 'inter') ids.add(c.font);
  for (const t of layout.texts) if (t.font !== 'inter') ids.add(t.font);
  return [...ids];
}

export function newElementId(): string {
  return Math.random().toString(36).slice(2, 10).padEnd(6, '0');
}
