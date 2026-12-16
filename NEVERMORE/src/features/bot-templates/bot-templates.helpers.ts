/**
 * Шаблоны сообщений бота (зеркало TGBOT/src/templates/template.render.ts для панели).
 * Сами шаблоны организатор присылает боту в личку: так проще всего вставить премиум-эмодзи.
 * Чистый модуль без алиасов — покрыт unit-тестами.
 */
export type BotTemplateKind = 'teamlist' | 'teamlist_row' | 'teamlist_empty' | 'lobby' | 'register' | 'payout';

export const BOT_TEMPLATE_INFO: Record<BotTemplateKind, { title: string; command: string; hint: string; fields: string[]; example: string }> = {
  teamlist: {
    title: 'Тимлист',
    command: '/template тимлист',
    hint: 'Шапка списка команд. {слоты} — сам список, строки по шаблону строки.',
    fields: ['{турнир}', '{дата}', '{стадия}', '{группа}', '{занято}', '{мест}', '{подтверждено}', '{слоты}', '{обновлено}'],
    example: '🏆 {турнир}\n📅 {дата} · {стадия} · {группа}\n👥 {занято}/{мест}\n\n{слоты}',
  },
  teamlist_row: {
    title: 'Тимлист: строка',
    command: '/template строка',
    hint: 'Одна строка команды. Заменяет формат «название / тег / капитан».',
    fields: ['{номер}', '{команда}', '{тег}', '{капитан}', '{вип}', '{галочка}', '{корона}'],
    example: '{номер}. {команда} | {тег} | {капитан} {вип}',
  },
  teamlist_empty: {
    title: 'Тимлист: пустой слот',
    command: '/template пусто',
    hint: 'Как выглядит свободный слот.',
    fields: ['{номер}'],
    example: '{номер}. Entry',
  },
  lobby: {
    title: 'ID и пароль',
    command: '/template айди',
    hint: 'Сообщение в теме ID и в личку капитанам. ID и пароль копируются касанием.',
    fields: ['{турнир}', '{стадия}', '{группа}', '{игра}', '{карта}', '{время}', '{айди}', '{пароль}'],
    example: '🎮 {группа} · матч {игра} · {карта}\n🕒 {время}\n\nID: {айди}\nPASS: {пароль}',
  },
  register: {
    title: 'Ответ на регистрацию',
    command: '/template регистрация',
    hint: 'Что бот пишет, когда команда прошла пруф и встала в слот (в тему и капитану в личку).',
    fields: ['{команда}', '{тег}', '{капитан}', '{слот}', '{группа}', '{стадия}', '{турнир}', '{время}'],
    example: '✅ {команда} — группа {группа}, слот {слот}\n🕒 {время}',
  },
  payout: {
    title: 'Оплата слота',
    command: '/template оплата',
    hint: 'Строка в ответе бота, когда в группе оплат записали оплату слота.',
    fields: ['{турнир}', '{стадия}', '{слот}', '{команда}', '{сумма}', '{плательщик}', '{дата}'],
    example: '💰 {команда} — {сумма} · {плательщик}',
  },
};

export const BOT_TEMPLATE_KINDS = Object.keys(BOT_TEMPLATE_INFO) as BotTemplateKind[];

/** Превью для панели: премиум-эмодзи показываются запасным обычным эмодзи, теги убираются. */
export function templatePreview(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

export function countPremiumEmoji(html: string): number {
  return (html.match(/<tg-emoji /g) ?? []).length;
}
