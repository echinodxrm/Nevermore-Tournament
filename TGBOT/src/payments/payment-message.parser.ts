/**
 * Сообщение об оплате слота (закрытая группа бота или поле «списком» в панели). Строки:
 *   DIAMONDS TOURNAMENT                    ← строки без суммы в начале — турнир и стадия
 *   QUARTERFINALS
 *   HyperPower 500 @iamx_o                 ← команда, сумма, кто платил
 *   4 Vortex Crush — 1 000 ₽ — @zk         ← число в начале — номер слота (для сверки), разделители «—», «|»
 *   KZ ALPHA | 2к тг | @kz_cap # без чека  ← «к» = тысячи, после «#» — комментарий
 * Сумма — последнее число строки (или с валютой). Без суммы строка не принимается.
 * Чистый модуль: та же копия в NEVERMORE/src/features/payments/payments.parser.ts.
 */
export const CURRENCIES = ['RUB', 'KZT', 'USD', 'EUR', 'UAH', 'BYN', 'UZS', 'USDT', 'UC'] as const;
export type Currency = (typeof CURRENCIES)[number];

export type PaymentItem = { slot: number | null; team: string; amount: number; currency: Currency; payer: string | null; note: string | null };
/** headers — строки без суммы до первой оплаты (турнир, стадия) */
export type PaymentParse = { headers: string[]; items: PaymentItem[]; errors: string[] };

const CURRENCY_WORDS: Array<[RegExp, Currency]> = [
  [/^(₽|руб\.?|рублей|р\.?|rub)$/i, 'RUB'],
  [/^(₸|тг|тенге|kzt)$/i, 'KZT'],
  [/^(\$|usd|долл\.?)$/i, 'USD'],
  [/^(€|eur|евро)$/i, 'EUR'],
  [/^(₴|грн|uah)$/i, 'UAH'],
  [/^(byn|бел\.?\s*руб)$/i, 'BYN'],
  [/^(uzs|сум)$/i, 'UZS'],
  [/^(usdt)$/i, 'USDT'],
  [/^(uc)$/i, 'UC'],
];

function currencyOf(word: string | undefined): Currency | null {
  if (!word) return null;
  for (const [re, c] of CURRENCY_WORDS) if (re.test(word.trim())) return c;
  return null;
}

const MONEY = /(\$|€)?\s*(\d{1,3}(?:[   .,]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*([кk](?![a-zа-я]))?\s*(₽|₸|₴|\$|€|руб\.?|рублей|р\.(?=\s|$)|р(?=\s|$)|rub|тг|тенге|kzt|usd|eur|евро|грн|uah|byn|uzs|сум|usdt|uc)?(?=[\s|—–,;:)]|$)/gi;
const PAYER = /@([A-Za-z0-9_]{4,32})\b/;
// Номер слота — число в начале строки, отделённое пробелом или «.», «)», «слот»; «4RMA» и «01 TEAM» — это названия
const SLOT = /^([1-9]\d{0,2})(?:[.)]|\s*(?:слот|место|м\.|slot|place)|(?:st|nd|rd|th|-?е|-?й)(?=\s))?(?:\s*[-–—:|])?\s+(?=\S)/i;

export function normalizeAmount(digits: string, cents: string | undefined, thousands: boolean): number {
  const whole = Number(digits.replace(/[   .,]/g, ''));
  const value = whole + (cents ? Number(cents.padEnd(2, '0')) / 100 : 0);
  return Math.round((thousands ? value * 1000 : value) * 100) / 100;
}

function cleanTeam(s: string): string {
  return s
    .replace(/\s*[|—–]\s*/g, ' ')
    .replace(/(^|\s)-(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:,;.-]+|[\s:,;.-]+$/g, '')
    .trim()
    .slice(0, 64);
}

/** Одна строка. null — в строке нет суммы. */
export function parsePaymentLine(raw: string, defaultCurrency: Currency = 'RUB'): PaymentItem | 'no_team' | null {
  let line = raw.replace(/[​-‍﻿]/g, '').trim();
  if (!line) return null;
  let note: string | null = null;
  const hash = line.search(/\s(#|\/\/)\s?/);
  if (hash >= 0) {
    note = line.slice(hash).replace(/^\s*(#|\/\/)\s*/, '').slice(0, 300) || null;
    line = line.slice(0, hash).trim();
  }
  const rec = PAYER.exec(line);
  const payer = rec ? (rec[1] as string) : null;
  if (rec) line = (line.slice(0, rec.index) + ' ' + line.slice(rec.index + rec[0].length)).trim();
  let slot: number | null = null;
  const pm = SLOT.exec(line);
  if (pm) {
    const n = Number(pm[1]);
    // «4RMA academy», «01 TEAM 5000»: число — слот, только если после него ещё есть сумма
    const rest = line.slice(pm[0].length);
    if (n >= 1 && n <= 200 && [...rest.matchAll(MONEY)].length > 0) {
      slot = n;
      line = rest;
    }
  }
  const matches = [...line.matchAll(MONEY)];
  if (!matches.length) return null;
  // С валютой — приоритетнее; иначе последнее число строки
  const withCurrency = matches.filter((m) => m[1] || m[5]);
  const m = (withCurrency.length ? withCurrency[withCurrency.length - 1] : matches[matches.length - 1]) as RegExpMatchArray;
  const amount = normalizeAmount(m[2] as string, m[3], Boolean(m[4]));
  if (!(amount > 0) || amount >= 1e9) return null;
  const currency = currencyOf(m[5]) ?? currencyOf(m[1]) ?? defaultCurrency;
  const team = cleanTeam(line.slice(0, m.index) + ' ' + line.slice((m.index ?? 0) + m[0].length));
  if (!team) return 'no_team';
  return { slot, team, amount, currency, payer, note };
}

export function parsePaymentMessage(text: string, defaultCurrency: Currency = 'RUB'): PaymentParse {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 60);
  const items: PaymentItem[] = [];
  const errors: string[] = [];
  const headers: string[] = [];
  for (const l of lines) {
    const r = parsePaymentLine(l, defaultCurrency);
    if (r && r !== 'no_team') items.push(r);
    else if (!items.length && r === null && headers.length < 2) headers.push(l.replace(/^(турнир|стадия|tournament|stage)\s*[:\-–—]\s*/i, '').slice(0, 120));
    else errors.push(l.slice(0, 80));
  }
  return { headers, items, errors };
}

/** Сравнение названия (турнира или стадии) из сообщения со списком: точное или единственное по началу. */
export function matchTitle(hint: string, titles: ReadonlyArray<{ id: string; title: string }>): string | null {
  const norm = (v: string) => v.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const h = norm(hint);
  if (!h) return null;
  const exact = titles.filter((t) => norm(t.title) === h);
  if (exact.length === 1) return (exact[0] as { id: string }).id;
  const partial = titles.filter((t) => norm(t.title).startsWith(h) || h.startsWith(norm(t.title)));
  return partial.length === 1 ? (partial[0] as { id: string }).id : null;
}

export function formatMoney(amount: number, currency: Currency): string {
  const sign: Partial<Record<Currency, string>> = { RUB: '₽', KZT: '₸', USD: '$', EUR: '€', UAH: '₴' };
  const n = amount.toLocaleString('ru-RU', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).replace(/ /g, ' ');
  return `${n} ${sign[currency] ?? currency}`;
}
