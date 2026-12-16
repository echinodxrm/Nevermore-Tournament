import { z } from 'zod';

/**
 * Сезонные темы. Тема меняет акцентный цвет (CSS-переменные, [data-theme]), украшения фона
 * и маскота. Белый текст на акценте и акцентный текст на карточке проходят WCAG AA во всех темах.
 */
export const THEMES = ['default', 'newyear', 'valentine', 'nauryz', 'easter', 'halloween'] as const;
export type ThemeId = (typeof THEMES)[number];

export const THEME_LABELS: Record<ThemeId, string> = {
  default: 'Обычная',
  newyear: 'Новый год',
  valentine: '14 февраля',
  nauryz: 'Наурыз',
  easter: 'Пасха',
  halloween: 'Хеллоуин',
};

/** Что видно в теме — для подсказки в овнерке. */
export const THEME_HINTS: Record<ThemeId, string> = {
  default: 'Красный NEVERMORE, без украшений',
  newyear: 'Ледяной синий, падающий снег',
  valentine: 'Малиновый, лёгкие сердечки',
  nauryz: 'Бирюза, золотые искры',
  easter: 'Весенний зелёный, лепестки',
  halloween: 'Тыквенный оранжевый, летучие мыши',
};

/** Акцент темы в HEX — для картинок, которые рисуются вне CSS (итоги для Telegram). */
export const THEME_ACCENT_HEX: Record<ThemeId, { accent: string; glow: string }> = {
  default: { accent: '#E50F18', glow: '#5E0A10' },
  newyear: { accent: '#1D6AD0', glow: '#0F2C55' },
  valentine: { accent: '#C81E63', glow: '#5A0F2E' },
  nauryz: { accent: '#0E7480', glow: '#0B3B40' },
  easter: { accent: '#217346', glow: '#123D27' },
  halloween: { accent: '#C2410C', glow: '#4A1A05' },
};

export type ThemeWindow = { theme: Exclude<ThemeId, 'default'>; from: string; to: string };
export type ThemeSettings = { mode: 'manual' | 'auto'; manualTheme: ThemeId; schedule: ThemeWindow[] };

const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const themeWindowSchema = z
  .object({
    theme: z.enum(['newyear', 'valentine', 'nauryz', 'easter', 'halloween']),
    from: z.string(),
    to: z.string(),
  })
  .superRefine((w, ctx) => {
    const auto = w.from === 'auto' && w.to === 'auto';
    if (auto && w.theme !== 'easter') ctx.addIssue({ code: 'custom', message: '«Авто» — только для Пасхи', path: ['from'] });
    if (!auto && (!MMDD.test(w.from) || !MMDD.test(w.to))) ctx.addIssue({ code: 'custom', message: 'Даты в формате ММ-ДД, например 12-15', path: ['from'] });
  });

export const themeSettingsSchema = z.object({
  mode: z.enum(['manual', 'auto']),
  manualTheme: z.enum(THEMES),
  schedule: z.array(themeWindowSchema).max(12, 'Не больше 12 периодов'),
});

export const DEFAULT_SCHEDULE: ThemeWindow[] = [
  { theme: 'newyear', from: '12-15', to: '01-10' },
  { theme: 'valentine', from: '02-10', to: '02-15' },
  { theme: 'nauryz', from: '03-18', to: '03-25' },
  { theme: 'easter', from: 'auto', to: 'auto' },
  { theme: 'halloween', from: '10-25', to: '11-01' },
];

/** Православная Пасха (алгоритм Меёса для юлианского календаря + перевод в григорианский). */
export function orthodoxEaster(year: number): { month: number; day: number } {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  // Разница юлианского и григорианского календарей: 13 дней в 1900–2099
  const julian = Date.UTC(year, month - 1, day);
  const greg = new Date(julian + 13 * 86_400_000);
  return { month: greg.getUTCMonth() + 1, day: greg.getUTCDate() };
}

function mmddNumber(mmdd: string): number {
  const [m, d] = mmdd.split('-').map(Number);
  return m! * 100 + d!;
}

/** Дата в Москве как MMDD-число (сайт и турниры живут по МСК). */
export function mskParts(now: Date): { year: number; mmdd: number } {
  const msk = new Date(now.getTime() + 3 * 3_600_000);
  return { year: msk.getUTCFullYear(), mmdd: (msk.getUTCMonth() + 1) * 100 + msk.getUTCDate() };
}

function inWindow(mmdd: number, from: number, to: number): boolean {
  // Период через Новый год (12-15 → 01-10)
  return from <= to ? mmdd >= from && mmdd <= to : mmdd >= from || mmdd <= to;
}

export function windowFor(w: ThemeWindow, year: number): { from: number; to: number } | null {
  if (w.from === 'auto' && w.to === 'auto') {
    // Пасха: за 3 дня до и неделя после
    const e = orthodoxEaster(year);
    const day = Date.UTC(year, e.month - 1, e.day);
    const f = new Date(day - 3 * 86_400_000);
    const t = new Date(day + 7 * 86_400_000);
    return { from: (f.getUTCMonth() + 1) * 100 + f.getUTCDate(), to: (t.getUTCMonth() + 1) * 100 + t.getUTCDate() };
  }
  if (!MMDD.test(w.from) || !MMDD.test(w.to)) return null;
  return { from: mmddNumber(w.from), to: mmddNumber(w.to) };
}

/** Какая тема сейчас: ручная — всегда она; по датам — первый подходящий период, иначе обычная. */
export function resolveTheme(settings: ThemeSettings, now: Date): ThemeId {
  if (settings.mode === 'manual') return settings.manualTheme;
  const { year, mmdd } = mskParts(now);
  for (const w of settings.schedule) {
    const win = windowFor(w, year);
    if (win && inWindow(mmdd, win.from, win.to)) return w.theme;
  }
  return 'default';
}

/** Безопасно прочитать расписание из БД (чужие поля и мусор отбрасываются). */
export function parseSchedule(raw: unknown): ThemeWindow[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((w) => {
    const p = themeWindowSchema.safeParse(w);
    return p.success ? [p.data] : [];
  });
}

export function isThemeId(v: unknown): v is ThemeId {
  return typeof v === 'string' && (THEMES as readonly string[]).includes(v);
}
