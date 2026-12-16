import { z } from 'zod';

/**
 * Комьюнити (H): «ищу команду» / «ищем игроков». Чистый модуль: схемы и подписи,
 * общие для Mini App, сайта и тестов.
 */

export const LFG_ROLES = ['igl', 'fragger', 'support', 'sniper', 'scout', 'any'] as const;
export const LFG_DEVICES = ['phone', 'tablet', 'emulator'] as const;
export const LFG_LANGUAGES = ['ru', 'en', 'uz', 'kk', 'other'] as const;
export const LFG_REPORT_REASONS = ['spam', 'offensive', 'scam', 'other'] as const;

export const ROLE_LABELS: Record<(typeof LFG_ROLES)[number], string> = { igl: 'IGL', fragger: 'Фраггер', support: 'Саппорт', sniper: 'Снайпер', scout: 'Скаут', any: 'Любая роль' };
export const DEVICE_LABELS: Record<(typeof LFG_DEVICES)[number], string> = { phone: 'Телефон', tablet: 'Планшет', emulator: 'Эмулятор' };
export const LANGUAGE_LABELS: Record<(typeof LFG_LANGUAGES)[number], string> = { ru: 'Русский', en: 'English', uz: 'Oʻzbek', kk: 'Қазақ', other: 'Другой' };
export const REPORT_LABELS: Record<(typeof LFG_REPORT_REASONS)[number], string> = { spam: 'Спам или реклама', offensive: 'Оскорбления', scam: 'Мошенничество', other: 'Другое' };

const text = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max, `До ${max} символов`);

export const lfgCreateSchema = z
  .object({
    kind: z.enum(['player', 'team']),
    title: text(5, 80, 'Заголовок — от 5 символов'),
    body: z.string().trim().max(600, 'До 600 символов').default(''),
    roles: z.array(z.enum(LFG_ROLES)).max(6).default([]),
    teamName: z
      .string()
      .trim()
      .max(48, 'До 48 символов')
      .optional()
      .transform((v) => (v ? v : null)),
    playersNeeded: z.number().int().min(1).max(4).nullable().optional().transform((v) => v ?? null),
    device: z.enum(LFG_DEVICES).nullable().optional().transform((v) => v ?? null),
    language: z.enum(LFG_LANGUAGES).default('ru'),
  })
  .refine((v) => v.kind === 'player' || v.playersNeeded !== null, { message: 'Сколько игроков ищете?', path: ['playersNeeded'] })
  .transform((v) => (v.kind === 'player' ? { ...v, teamName: null, playersNeeded: null } : v));
export type LfgCreateInput = z.output<typeof lfgCreateSchema>;

export const lfgRespondSchema = z.object({ postId: z.string().uuid(), message: z.string().trim().max(300, 'До 300 символов').default('') });
export const lfgReportSchema = z.object({
  postId: z.string().uuid(),
  reason: z.enum(LFG_REPORT_REASONS),
  comment: z.string().trim().max(300, 'До 300 символов').optional().transform((v) => (v ? v : null)),
});
export const lfgPostRefSchema = z.object({ postId: z.string().uuid() });

export const LFG_ERRORS: Record<string, string> = {
  banned: 'Публиковать и откликаться нельзя: аккаунт в бан-листе площадки',
  too_many_active: 'У вас уже 3 активных объявления — закройте одно из них',
  daily_limit: 'Лимит на сегодня исчерпан, попробуйте завтра',
  not_found: 'Объявление закрыто или удалено',
  own_post: 'Это ваше объявление',
  already_responded: 'Вы уже откликнулись на это объявление',
};

/** «2 ч назад», «3 дн назад» — без часового пояса, относительно сейчас. */
export function agoRu(iso: string, now: Date = new Date()): string {
  const m = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ч назад`;
  return `${Math.floor(h / 24)} дн назад`;
}
