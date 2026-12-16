import { z } from 'zod';

/** Обязательные каналы сезона (хранятся в advent_seasons.required_chats). */
export const requiredChatSchema = z.object({
  chat_id: z.number().int().refine((v) => v !== 0),
  title: z.string().trim().min(1).max(60),
  url: z.string().trim().url().max(200).refine((u) => u.startsWith('https://t.me/'), 'ссылка вида https://t.me/…'),
});
export type RequiredChat = z.infer<typeof requiredChatSchema>;

export type AdventDayState = {
  day: number;
  isFat: boolean;
  configured: boolean;
  opened: boolean;
  title: string | null;
  points: number | null;
  tickets: number | null;
  promoCode: string | null;
  promoMissing: boolean;
};

export type AdventState = {
  active: true;
  seasonId: string;
  year: number;
  title: string;
  startsOn: string;
  daysCount: number;
  today: number;
  catchUpDays: number;
  requiredChats: RequiredChat[];
  seedHash: string | null;
  drawn: boolean;
  notify: boolean;
  days: AdventDayState[];
  totals: { opened: number; points: number; tickets: number };
  badges: Array<{ title: string; emoji: string }>;
};

export type OpenResult =
  | {
      ok: true;
      day: number;
      title: string | null;
      description: string | null;
      points: number;
      tickets: number;
      badge: { title: string; emoji: string } | null;
      promoCode: string | null;
      promoMissing: boolean;
    }
  | { ok: false; error: string; message: string; chats?: RequiredChat[] };

/** Тексты отказов — одни и те же по смыслу на сайте и в боте. */
export const OPEN_ERRORS: Record<string, string> = {
  no_season: 'Адвент сейчас не проводится',
  invalid_day: 'Такого дня нет',
  day_locked: 'Этот день ещё закрыт — он откроется в 00:00 по Москве',
  day_missed: 'Этот день уже прошёл',
  day_not_configured: 'Этот день ещё готовится — загляните чуть позже',
  already_opened: 'Этот день уже открыт',
  not_subscribed: 'Сначала подпишитесь на каналы ниже',
  condition_failed: 'Это особый день: он открывается тем, кто недавно сыграл матч в турнире Nevermore (капитаном команды)',
  check_unavailable: 'Не получилось проверить подписку. Попробуйте через минуту',
  invalid_input: 'Не получилось',
};

/** Разбор ответа RPC advent_state (snake_case из базы → поля интерфейса). */
export function parseAdventState(raw: unknown): AdventState | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || r.active !== true) return null;
  const chats = z.array(requiredChatSchema).safeParse(r.required_chats);
  const days = Array.isArray(r.days) ? (r.days as Array<Record<string, unknown>>) : [];
  const totals = (r.totals ?? {}) as Record<string, unknown>;
  return {
    active: true,
    seasonId: String(r.season_id),
    year: Number(r.year),
    title: String(r.title),
    startsOn: String(r.starts_on),
    daysCount: Number(r.days_count),
    today: Number(r.today),
    catchUpDays: Number(r.catch_up_days),
    requiredChats: chats.success ? chats.data : [],
    seedHash: typeof r.seed_hash === 'string' ? r.seed_hash : null,
    drawn: r.drawn === true,
    notify: r.notify !== false,
    days: days.map((d) => ({
      day: Number(d.day),
      isFat: d.is_fat === true,
      configured: d.configured === true,
      opened: d.opened === true,
      title: typeof d.title === 'string' ? d.title : null,
      points: typeof d.points === 'number' ? d.points : null,
      tickets: typeof d.tickets === 'number' ? d.tickets : null,
      promoCode: typeof d.promo_code === 'string' ? d.promo_code : null,
      promoMissing: d.promo_missing === true,
    })),
    totals: { opened: Number(totals.opened ?? 0), points: Number(totals.points ?? 0), tickets: Number(totals.tickets ?? 0) },
    badges: Array.isArray(r.badges) ? (r.badges as Array<{ title: string; emoji: string }>) : [],
  };
}

/** Статус клетки календаря для отрисовки (сайт и бот считают одинаково). */
export type DayCellStatus = 'opened' | 'today' | 'available' | 'locked' | 'missed';

export function dayCellStatus(day: AdventDayState, today: number, catchUpDays: number): DayCellStatus {
  if (day.opened) return 'opened';
  if (day.day > today) return 'locked';
  if (day.day === today) return 'today';
  return day.day >= today - catchUpDays ? 'available' : 'missed';
}

/**
 * Обязательные каналы: по одному в строке «chat_id | Название | https://t.me/…».
 * chat_id канала — отрицательное число вида -100…; бот должен быть в канале администратором.
 */
export function parseRequiredChats(text: string): { ok: true; chats: RequiredChat[] } | { ok: false; error: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 5) return { ok: false, error: 'Не больше 5 каналов' };
  const chats: RequiredChat[] = [];
  for (const [i, line] of lines.entries()) {
    const [idRaw, title, url] = line.split('|').map((p) => p.trim());
    const parsed = requiredChatSchema.safeParse({ chat_id: Number(idRaw), title, url });
    if (!/^-?\d{5,20}$/.test(idRaw ?? '') || !parsed.success) {
      return { ok: false, error: `Строка ${i + 1}: нужно «-1001234567890 | Название | https://t.me/канал»` };
    }
    chats.push(parsed.data);
  }
  return { ok: true, chats };
}

/** Коды промо: по одному в строке, 1–64 символа без пробелов внутри; не больше 5000 за раз. */
export function parseCodes(text: string): { ok: true; codes: string[] } | { ok: false; error: string } {
  const codes = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (codes.length === 0) return { ok: false, error: 'Вставьте коды, по одному в строке' };
  if (codes.length > 5000) return { ok: false, error: 'Не больше 5000 кодов за раз' };
  const bad = codes.findIndex((c) => c.length > 64 || /\s/.test(c));
  if (bad >= 0) return { ok: false, error: `Строка ${bad + 1}: код до 64 символов без пробелов` };
  return { ok: true, codes };
}
