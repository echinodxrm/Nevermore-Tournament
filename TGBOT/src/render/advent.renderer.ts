import { bold, code, escapeHtml } from '../telegram/telegram-html.helpers.ts';

/**
 * Адвент в боте: текст и клавиатура-календарь (ящики аирдропа). Чистые функции с тестами.
 * Награды неоткрытых дней не показываются — их не отдаёт и сама база (advent_state).
 */
export type AdventChat = { chat_id: number; title: string; url: string };
export type AdventDay = { day: number; isFat: boolean; configured: boolean; opened: boolean; title: string | null; promoCode: string | null };
export type AdventView = {
  title: string;
  year: number;
  daysCount: number;
  today: number;
  catchUpDays: number;
  requiredChats: AdventChat[];
  notify: boolean;
  days: AdventDay[];
  totals: { opened: number; points: number; tickets: number };
  badges: Array<{ title: string; emoji: string }>;
};

type Button = { text: string; callback_data: string };

export function cellStatus(d: AdventDay, today: number, catchUp: number): 'opened' | 'today' | 'available' | 'locked' | 'missed' {
  if (d.opened) return 'opened';
  if (d.day > today) return 'locked';
  if (d.day === today) return 'today';
  return d.day >= today - catchUp ? 'available' : 'missed';
}

const ICON = { opened: '✅', today: '🎁', available: '📦', locked: '🔒', missed: '▫️' } as const;

export function adventKeyboard(v: AdventView): Button[][] {
  const rows: Button[][] = [];
  let row: Button[] = [];
  for (const d of v.days) {
    const status = cellStatus(d, v.today, v.catchUpDays);
    const fat = d.isFat && status !== 'opened' ? '🔥' : '';
    row.push({ text: `${ICON[status]}${fat}${d.day}`, callback_data: `adv:o:${d.day}` });
    if (row.length === 7) {
      rows.push(row);
      row = [];
    }
  }
  if (row.length) rows.push(row);
  rows.push([
    { text: '🔄 Обновить', callback_data: 'adv:g' },
    { text: v.notify ? '🔔 Напоминания: вкл' : '🔕 Напоминания: выкл', callback_data: `adv:n:${v.notify ? 0 : 1}` },
  ]);
  return rows;
}

export function adventText(v: AdventView, siteUrl: string): string {
  const running = v.today >= 1 && v.today <= v.daysCount;
  const head = running ? `День ${bold(String(v.today))} из ${v.daysCount}` : v.today < 1 ? `Старт через ${1 - v.today} дн.` : 'Адвент завершён';
  const lines = [
    `🎄 ${bold(v.title)}`,
    head,
    '',
    `Открыто: ${v.totals.opened} · очки: ${v.totals.points} · билеты: ${v.totals.tickets} 🎟`,
  ];
  if (v.badges.length) lines.push(`Значки: ${v.badges.map((b) => `${escapeHtml(b.emoji)} ${escapeHtml(b.title)}`).join(', ')}`);
  if (v.requiredChats.length) {
    lines.push('', 'Условие — подписка: ' + v.requiredChats.map((c) => `<a href="${escapeHtml(c.url)}">${escapeHtml(c.title)}</a>`).join(', '));
  }
  lines.push('', '🎁 сегодня · 📦 можно догнать · 🔥 особый день (для сыгравших матч) · 🔒 ещё закрыт');
  lines.push(`Тот же календарь на сайте: ${escapeHtml(siteUrl)}/advent`);
  return lines.join('\n');
}

export type RewardView = {
  day: number;
  title: string | null;
  description: string | null;
  points: number;
  tickets: number;
  badge: { title: string; emoji: string } | null;
  promoCode: string | null;
  promoMissing: boolean;
};

export function rewardText(r: RewardView): string {
  const lines = [`🎁 ${bold(`День ${r.day}`)}${r.title ? ` — ${escapeHtml(r.title)}` : ''}`];
  if (r.description) lines.push(escapeHtml(r.description));
  const gifts: string[] = [];
  if (r.points > 0) gifts.push(`+${r.points} очков`);
  if (r.tickets > 0) gifts.push(`+${r.tickets} 🎟 на розыгрыш`);
  if (r.badge) gifts.push(`значок ${escapeHtml(r.badge.emoji)} ${escapeHtml(r.badge.title)}`);
  if (gifts.length) lines.push('', gifts.join(' · '));
  if (r.promoCode) lines.push('', `Промокод: ${code(r.promoCode)}`);
  if (r.promoMissing) lines.push('', 'Промокоды этого дня закончились — очки и билеты начислены.');
  return lines.join('\n');
}

export function dailyText(day: number, daysCount: number | null): string {
  return `🎄 Открылся ${bold(`день ${day}`)}${daysCount ? ` из ${daysCount}` : ''} адвента. Заберите подарок — ящик ждёт до полуночи.`;
}

/** callback_data адвента: «adv:g», «adv:o:<день>», «adv:n:0|1». Права и окно дня проверяет база. */
export type AdventCallback = { type: 'grid' } | { type: 'open'; day: number } | { type: 'notify'; on: boolean };

export function decodeAdventCallback(data: string | undefined): AdventCallback | null {
  if (!data || data.length > 16) return null;
  if (data === 'adv:g') return { type: 'grid' };
  const open = /^adv:o:([1-9]|[12][0-9]|3[01])$/.exec(data);
  if (open) return { type: 'open', day: Number(open[1]) };
  const n = /^adv:n:([01])$/.exec(data);
  if (n) return { type: 'notify', on: n[1] === '1' };
  return null;
}

/** Ответ RPC advent_state → вид для бота. null — сезона нет. */
export function parseAdventView(raw: unknown): AdventView | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || r.active !== true) return null;
  const chats = Array.isArray(r.required_chats) ? (r.required_chats as Array<Record<string, unknown>>) : [];
  const days = Array.isArray(r.days) ? (r.days as Array<Record<string, unknown>>) : [];
  const totals = (r.totals ?? {}) as Record<string, unknown>;
  return {
    title: String(r.title ?? 'Адвент'),
    year: Number(r.year),
    daysCount: Number(r.days_count),
    today: Number(r.today),
    catchUpDays: Number(r.catch_up_days ?? 0),
    requiredChats: chats
      .filter((c) => typeof c.chat_id === 'number' && typeof c.url === 'string' && String(c.url).startsWith('https://t.me/'))
      .map((c) => ({ chat_id: Number(c.chat_id), title: String(c.title ?? 'канал'), url: String(c.url) })),
    notify: r.notify !== false,
    days: days.map((d) => ({
      day: Number(d.day),
      isFat: d.is_fat === true,
      configured: d.configured === true,
      opened: d.opened === true,
      title: typeof d.title === 'string' ? d.title : null,
      promoCode: typeof d.promo_code === 'string' ? d.promo_code : null,
    })),
    totals: { opened: Number(totals.opened ?? 0), points: Number(totals.points ?? 0), tickets: Number(totals.tickets ?? 0) },
    badges: Array.isArray(r.badges) ? (r.badges as Array<{ title: string; emoji: string }>) : [],
  };
}

export const ADVENT_ERRORS: Record<string, string> = {
  no_season: 'Адвент сейчас не проводится',
  invalid_day: 'Такого дня нет',
  day_locked: 'Этот день ещё закрыт — откроется в 00:00 по Москве',
  day_missed: 'Этот день уже прошёл',
  day_not_configured: 'Этот день ещё готовится — загляните позже',
  already_opened: 'Этот день уже открыт',
  not_subscribed: 'Сначала подпишитесь на каналы из описания',
  condition_failed: 'Особый день: открывается капитанам команд, недавно сыгравших матч в турнире Nevermore',
  check_unavailable: 'Не получилось проверить подписку, попробуйте через минуту',
};
