/** Форматирование дат. Все даты в БД — timestamptz (UTC); по умолчанию показываем МСК. */
export const DEFAULT_TZ = 'Europe/Moscow';

/**
 * Язык публичных страниц (те же значения, что в i18n/dictionaries). Модуль чистый и покрыт
 * тестами без сборки, поэтому несколько фраз продублированы здесь, а не импортируются.
 */
type Locale = 'ru' | 'en';
const TEXT = {
  ru: { intl: 'ru-RU', timeNotSet: 'Время не назначено', datesTbd: 'Даты уточняются', from: 'с', until: 'до', yourTime: 'у вас' },
  en: { intl: 'en-GB', timeNotSet: 'Time not set', datesTbd: 'Dates to be announced', from: 'from', until: 'until', yourTime: 'your time' },
} as const;
const intl = (locale: Locale) => TEXT[locale].intl;

export function formatTime(iso: string, timeZone = DEFAULT_TZ, locale: Locale = 'ru'): string {
  return new Date(iso).toLocaleTimeString(intl(locale), { hour: '2-digit', minute: '2-digit', timeZone });
}

export function formatShortDate(iso: string, timeZone = DEFAULT_TZ, locale: Locale = 'ru'): string {
  return new Date(iso).toLocaleDateString(intl(locale), { day: 'numeric', month: 'short', timeZone });
}

export function formatDay(iso: string, timeZone = DEFAULT_TZ, locale: Locale = 'ru'): string {
  return new Date(iso).toLocaleDateString(intl(locale), { weekday: 'long', day: 'numeric', month: 'long', timeZone });
}

export function formatDateTime(iso: string, timeZone = DEFAULT_TZ): string {
  return new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone });
}

/** ISO (UTC) → значение для <input type="datetime-local"> в МСК. */
export function toMskInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 3 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}

/** «24/11, 17:30 MSK» — как в шапке группы. */
export function formatGroupStart(iso: string | null, timeZone = DEFAULT_TZ, locale: Locale = 'ru'): string {
  if (!iso) return TEXT[locale].timeNotSet;
  const d = new Date(iso);
  const day = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone }).replace('.', '/');
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone });
  return `${day}, ${time}${timeZone === DEFAULT_TZ ? ' MSK' : ''}`;
}

export function formatDateRange(startsAt: string | null, endsAt: string | null, timeZone = DEFAULT_TZ, locale: Locale = 'ru'): string {
  const t = TEXT[locale];
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(t.intl, { day: 'numeric', month: 'long', timeZone });
  if (!startsAt && !endsAt) return t.datesTbd;
  if (startsAt && !endsAt) return `${t.from} ${fmt(startsAt)}`;
  if (!startsAt && endsAt) return `${t.until} ${fmt(endsAt)}`;
  const a = fmt(startsAt as string);
  const b = fmt(endsAt as string);
  return a === b ? a : `${a} — ${b}`;
}

/** Ключ дня в часовом поясе для группировки расписания. */
export function dayKey(iso: string, timeZone = DEFAULT_TZ): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone });
}

export function groupByDay<T extends { startsAt: string }>(items: T[], timeZone = DEFAULT_TZ, locale: Locale = 'ru'): Array<{ key: string; label: string; items: T[] }> {
  const days = new Map<string, { key: string; label: string; items: T[] }>();
  for (const item of items) {
    const key = dayKey(item.startsAt, timeZone);
    const day = days.get(key) ?? { key, label: formatDay(item.startsAt, timeZone, locale), items: [] };
    day.items.push(item);
    days.set(key, day);
  }
  return [...days.values()];
}

export function pluralRu(count: number, forms: [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

export const tournamentStatusLabel = { upcoming: 'Скоро', live: 'Идёт', finished: 'Завершён' } as const;
export const matchStatusLabel = { scheduled: 'Запланирован', live: 'Идёт', finished: 'Завершён', postponed: 'Перенесён' } as const;
export const stageStatusLabel = { registration: 'Принимает заявки', confirmation: 'Подтверждения', running: 'Идёт', finished: 'Завершён' } as const;
export const groupStatusLabel = {
  draft: 'Черновик',
  collecting: 'Сбор команд',
  confirming: 'Подтверждения',
  ready: 'Готова',
  running: 'Идёт',
  finished: 'Завершена',
} as const;

export const slotSourceLabel = { qualified: 'Прошла отбор', manual: 'Вручную', replacement: 'Замена', reserve: 'Резерв' } as const;

/** «01», «09», «19» — номер слота как на карточках. */
export function slotNumberLabel(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Число с точностью до сотых без хвостовых нулей: 12, 12.5, 0.33. */
export function formatPoints(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Подсказка «у вас 20:00» для зрителя не из Москвы. null — часовой пояс совпадает с МСК
 * в этот момент или неизвестен. Если у зрителя уже другой день, добавляется дата.
 */
export function localTimeHint(iso: string, userTimeZone: string | null | undefined, locale: Locale = 'ru'): string | null {
  if (!userTimeZone) return null;
  let local: string;
  let msk: string;
  try {
    local = formatDateTime(iso, userTimeZone);
    msk = formatDateTime(iso, DEFAULT_TZ);
  } catch {
    return null;
  }
  if (local === msk) return null;
  const sameDay = formatShortDate(iso, userTimeZone) === formatShortDate(iso, DEFAULT_TZ);
  return `${TEXT[locale].yourTime} ${sameDay ? '' : `${formatShortDate(iso, userTimeZone, locale)}, `}${formatTime(iso, userTimeZone, locale)}`;
}
