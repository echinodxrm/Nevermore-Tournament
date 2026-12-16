import { z } from 'zod';

/** Рекламные места. Ссылка — только https (никаких javascript:, tg:// и http). */
export const AD_SLOTS = ['home_top', 'home_inline', 'events', 'event_page', 'tma_home', 'tma_tournaments'] as const;
export type AdSlot = (typeof AD_SLOTS)[number];

export const AD_SLOT_LABELS: Record<AdSlot, string> = {
  home_top: 'Сайт: главная, сверху',
  home_inline: 'Сайт: главная, между блоками',
  events: 'Сайт: список турниров',
  event_page: 'Сайт: страница турнира',
  tma_home: 'Mini App: главная',
  tma_tournaments: 'Mini App: турниры',
};

export type PublicAd = { id: string; title: string; subtitle: string | null; imageUrl: string | null; href: string };

const httpsUrl = z
  .string()
  .trim()
  .max(500, 'Ссылка слишком длинная')
  .regex(/^https:\/\/[^\s<>"']{3,500}$/, 'Нужна ссылка https://…');

const optionalDate = z
  .string()
  .trim()
  .optional()
  // Поле datetime-local приходит без пояса — это время по Москве
  .transform((v) => (v ? (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+03:00` : v) : null))
  .refine((v) => v === null || !Number.isNaN(Date.parse(v)), 'Неверная дата');

export const adFieldsSchema = z
  .object({
    slot: z.enum(AD_SLOTS, { errorMap: () => ({ message: 'Выберите место' }) }),
    title: z.string().trim().min(1, 'Заголовок').max(80, 'До 80 символов'),
    subtitle: z
      .string()
      .trim()
      .max(160, 'До 160 символов')
      .optional()
      .transform((v) => (v ? v : null)),
    linkUrl: httpsUrl,
    isActive: z.boolean(),
    startsAt: optionalDate,
    endsAt: optionalDate,
    position: z.coerce.number().int().min(0).max(1000).default(0),
  })
  .refine((v) => !v.startsAt || !v.endsAt || Date.parse(v.endsAt) > Date.parse(v.startsAt), { message: 'Конец позже начала', path: ['endsAt'] });
export type AdFields = z.output<typeof adFieldsSchema>;

/** Показывается ли объявление сейчас. */
export function adLive(ad: { isActive: boolean; startsAt: string | null; endsAt: string | null }, now: Date): boolean {
  if (!ad.isActive) return false;
  if (ad.startsAt && Date.parse(ad.startsAt) > now.getTime()) return false;
  if (ad.endsAt && Date.parse(ad.endsAt) <= now.getTime()) return false;
  return true;
}

/** Переход по рекламе только на https — на случай, если в базе окажется что-то другое. */
export function safeAdTarget(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}
