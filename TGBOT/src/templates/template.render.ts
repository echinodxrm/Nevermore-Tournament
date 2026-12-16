/**
 * Шаблоны сообщений бота: подстановки {ключ} (можно по-русски: {команда}), проверка шаблона
 * и заполнение. Значения подставляются уже экранированными — шаблон остаётся корректным HTML.
 */
export type TemplateKind = 'teamlist' | 'teamlist_row' | 'teamlist_empty' | 'lobby' | 'register' | 'payout';

export const TEMPLATE_KINDS: readonly TemplateKind[] = ['teamlist', 'teamlist_row', 'teamlist_empty', 'lobby', 'register', 'payout'];

type Field = { key: string; ru: string; hint: string };

export const TEMPLATE_FIELDS: Record<TemplateKind, { title: string; required: string[]; fields: Field[] }> = {
  teamlist: {
    title: 'Тимлист (шапка и список)',
    required: ['slots'],
    fields: [
      { key: 'tournament', ru: 'турнир', hint: 'название турнира' },
      { key: 'date', ru: 'дата', hint: 'дата и время старта, МСК' },
      { key: 'stage', ru: 'стадия', hint: 'стадия' },
      { key: 'group', ru: 'группа', hint: 'группа' },
      { key: 'filled', ru: 'занято', hint: 'сколько команд' },
      { key: 'capacity', ru: 'мест', hint: 'вместимость' },
      { key: 'confirmed', ru: 'подтверждено', hint: 'сколько подтвердили' },
      { key: 'slots', ru: 'слоты', hint: 'список слотов (строки по шаблону строки)' },
      { key: 'updated', ru: 'обновлено', hint: 'время обновления, МСК' },
    ],
  },
  teamlist_row: {
    title: 'Тимлист: строка команды',
    required: ['team'],
    fields: [
      { key: 'n', ru: 'номер', hint: 'номер слота, 01' },
      { key: 'team', ru: 'команда', hint: 'название' },
      { key: 'tag', ru: 'тег', hint: 'тег' },
      { key: 'captain', ru: 'капитан', hint: '@капитан' },
      { key: 'vip', ru: 'вип', hint: '⭐ у VIP, иначе пусто' },
      { key: 'check', ru: 'галочка', hint: '✓ у подтвердивших' },
      { key: 'crown', ru: 'корона', hint: '👑 у прошедших из прошлой стадии' },
    ],
  },
  teamlist_empty: {
    title: 'Тимлист: пустой слот',
    required: ['n'],
    fields: [{ key: 'n', ru: 'номер', hint: 'номер слота, 01' }],
  },
  lobby: {
    title: 'ID и пароль',
    required: ['id'],
    fields: [
      { key: 'tournament', ru: 'турнир', hint: 'турнир' },
      { key: 'stage', ru: 'стадия', hint: 'стадия' },
      { key: 'group', ru: 'группа', hint: 'группа' },
      { key: 'game', ru: 'игра', hint: 'номер матча' },
      { key: 'map', ru: 'карта', hint: 'карта' },
      { key: 'time', ru: 'время', hint: 'старт, МСК' },
      { key: 'id', ru: 'айди', hint: 'Room ID (копируется касанием)' },
      { key: 'password', ru: 'пароль', hint: 'пароль (копируется касанием)' },
    ],
  },
  register: {
    title: 'Ответ на регистрацию',
    required: ['team'],
    fields: [
      { key: 'team', ru: 'команда', hint: 'название' },
      { key: 'tag', ru: 'тег', hint: 'тег' },
      { key: 'captain', ru: 'капитан', hint: '@капитан' },
      { key: 'slot', ru: 'слот', hint: 'номер слота' },
      { key: 'group', ru: 'группа', hint: 'группа' },
      { key: 'stage', ru: 'стадия', hint: 'стадия' },
      { key: 'tournament', ru: 'турнир', hint: 'турнир' },
      { key: 'time', ru: 'время', hint: 'старт группы, МСК' },
    ],
  },
  payout: {
    title: 'Оплата слота',
    required: ['amount'],
    fields: [
      { key: 'tournament', ru: 'турнир', hint: 'турнир' },
      { key: 'stage', ru: 'стадия', hint: 'стадия' },
      { key: 'slot', ru: 'слот', hint: 'номер слота, если указан' },
      { key: 'team', ru: 'команда', hint: 'команда' },
      { key: 'amount', ru: 'сумма', hint: 'сумма' },
      { key: 'payer', ru: 'плательщик', hint: '@кто платил' },
      { key: 'date', ru: 'дата', hint: 'дата оплаты' },
    ],
  },
};

const PLACEHOLDER = /\{([^{}\s]{1,20})\}/g;

function keyOf(kind: TemplateKind, raw: string): string | null {
  const name = raw.toLowerCase();
  const field = TEMPLATE_FIELDS[kind].fields.find((f) => f.key === name || f.ru === name);
  return field ? field.key : null;
}

export function parseTemplateKind(value: string | undefined): TemplateKind | null {
  const v = (value ?? '').toLowerCase();
  const aliases: Record<string, TemplateKind> = {
    teamlist: 'teamlist', тимлист: 'teamlist', row: 'teamlist_row', строка: 'teamlist_row', teamlist_row: 'teamlist_row',
    empty: 'teamlist_empty', пусто: 'teamlist_empty', teamlist_empty: 'teamlist_empty',
    id: 'lobby', lobby: 'lobby', айди: 'lobby', register: 'register', reg: 'register', регистрация: 'register', payout: 'payout', payment: 'payout', оплата: 'payout', выплата: 'payout',
  };
  return aliases[v] ?? null;
}

/** Неизвестные подстановки и отсутствующие обязательные — до сохранения шаблона. */
export function checkTemplate(kind: TemplateKind, html: string): { ok: true } | { ok: false; unknown: string[]; missing: string[] } {
  const used = new Set<string>();
  const unknown: string[] = [];
  for (const m of html.matchAll(PLACEHOLDER)) {
    const k = keyOf(kind, m[1] as string);
    if (k) used.add(k);
    else unknown.push(m[1] as string);
  }
  const missing = TEMPLATE_FIELDS[kind].required.filter((r) => !used.has(r));
  return unknown.length || missing.length ? { ok: false, unknown: [...new Set(unknown)], missing } : { ok: true };
}

/** values — уже готовый HTML (экранированный текст или разметка вроде <code>). */
export function fillTemplate(kind: TemplateKind, html: string, values: Record<string, string>): string {
  return html.replace(PLACEHOLDER, (whole, raw: string) => {
    const k = keyOf(kind, raw);
    return k && values[k] !== undefined ? values[k] : whole;
  });
}

/** Подсказка для организатора: список подстановок шаблона. */
export function templateHelp(kind: TemplateKind): string[] {
  return TEMPLATE_FIELDS[kind].fields.map((f) => `{${f.ru}} или {${f.key}} — ${f.hint}${TEMPLATE_FIELDS[kind].required.includes(f.key) ? ' (обязательно)' : ''}`);
}
