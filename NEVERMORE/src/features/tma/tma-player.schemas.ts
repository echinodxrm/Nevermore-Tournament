import { z } from 'zod';

/**
 * Схемы Mini App (E.5). Только zod — модуль покрыт unit-тестами без алиасов.
 * Всё, что приходит из Mini App, проверяется здесь; права — в RPC по telegram_user_id из сессии.
 */

export function isValidTimezone(tz: string): boolean {
  if (tz.length < 1 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('ru-RU', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Часовые пояса для выбора в профиле (основная аудитория — СНГ). Хранится IANA-имя. */
export const TMA_TIMEZONES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'Europe/Kaliningrad', label: 'Калининград (UTC+2)' },
  { id: 'Europe/Moscow', label: 'Москва (UTC+3)' },
  { id: 'Europe/Minsk', label: 'Минск (UTC+3)' },
  { id: 'Europe/Kyiv', label: 'Киев' },
  { id: 'Europe/Samara', label: 'Самара (UTC+4)' },
  { id: 'Asia/Tbilisi', label: 'Тбилиси (UTC+4)' },
  { id: 'Asia/Baku', label: 'Баку (UTC+4)' },
  { id: 'Asia/Yerevan', label: 'Ереван (UTC+4)' },
  { id: 'Asia/Yekaterinburg', label: 'Екатеринбург (UTC+5)' },
  { id: 'Asia/Tashkent', label: 'Ташкент (UTC+5)' },
  { id: 'Asia/Almaty', label: 'Алматы (UTC+5)' },
  { id: 'Asia/Bishkek', label: 'Бишкек (UTC+6)' },
  { id: 'Asia/Omsk', label: 'Омск (UTC+6)' },
  { id: 'Asia/Novosibirsk', label: 'Новосибирск (UTC+7)' },
  { id: 'Asia/Krasnoyarsk', label: 'Красноярск (UTC+7)' },
  { id: 'Asia/Irkutsk', label: 'Иркутск (UTC+8)' },
  { id: 'Asia/Vladivostok', label: 'Владивосток (UTC+10)' },
];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Не длиннее ${max} символов`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const tmaProfileSchema = z.object({
  gameNick: optionalText(32),
  pubgId: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null)
    .refine((v) => v === null || /^[0-9]{5,15}$/.test(v), 'PUBG ID — от 5 до 15 цифр'),
  publicDisplayName: optionalText(32),
  timezone: z.string().trim().refine(isValidTimezone, 'Неизвестный часовой пояс'),
  /** Рассылки организаторов (напоминания капитанам); отключается и кнопкой под рассылкой */
  notifications: z.boolean().optional().default(true),
});
export type TmaProfileInput = z.output<typeof tmaProfileSchema>;

export const tmaRegisterSchema = z.object({ qualificationId: z.string().uuid(), groupId: z.string().uuid() });
export const tmaDeclineSchema = z.object({ qualificationId: z.string().uuid() });

/** start_param из ссылки бота: reg_<uuid> открывает приглашение. Остальное игнорируется. */
export function parseTmaStartParam(
  value: string | null | undefined,
): { kind: 'reg'; qualificationId: string } | { kind: 'lfg'; postId: string } | { kind: 'org'; action: 'new' | 'transfer' } | null {
  if (!value) return null;
  // Из бота: /newtour → org_new, /transfer → org_transfer
  if (value === 'org_new' || value === 'org_transfer') return { kind: 'org', action: value === 'org_new' ? 'new' : 'transfer' };
  const m = /^(reg|lfg)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(value);
  if (!m?.[2]) return null;
  return m[1] === 'reg' ? { kind: 'reg', qualificationId: m[2] } : { kind: 'lfg', postId: m[2] };
}

/** Тексты ошибок RPC регистрации — те же, что в боте. */
export const TMA_REG_ERRORS: Record<string, string> = {
  not_found: 'Приглашение не найдено',
  not_captain: 'Регистрировать команду может только её капитан',
  not_admitted: 'Команда сейчас не допущена к регистрации',
  window_closed: 'Регистрация закрыта',
  group_not_found: 'Группа не найдена',
  group_full: 'В этой группе мест нет — выберите другую',
  team_already_in_stage: 'Команда уже стоит в другой группе этой стадии',
  proof_required: 'Сначала нужен засчитанный пруф (/proof в боте) — без него слот не занять',
};
