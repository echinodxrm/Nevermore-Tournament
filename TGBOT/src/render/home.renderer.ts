import { bold, code, escapeHtml, pre } from '../telegram/telegram-html.helpers.ts';

/**
 * Тексты «домашних» сообщений бота. Два разных мира:
 *  • игрок/капитан — регистрация, лобби, пруфы, адвент;
 *  • организатор (Telegram привязан к аккаунту панели) — управление в чатах турниров.
 * Команды организатора работают только после проверки привязки, прав в турнире и админства
 * в чате; разделение меню — чтобы игроки не видели лишнего, а не вместо проверки прав.
 */

export type InlineButton = { text: string; callback_data: string } | { text: string; url: string };
export type InlineKeyboard = InlineButton[][];

/**
 * Публичный адрес сайта для кнопок. Telegram не принимает в кнопках http и localhost,
 * а Mini App работает только по HTTPS — пока сайт не опубликован, кнопки не показываем.
 */
export function publicSiteUrl(appBaseUrl: string): string | null {
  try {
    const u = new URL(appBaseUrl);
    if (u.protocol !== 'https:') return null;
    if (u.hostname === 'localhost' || u.hostname.endsWith('.localhost') || /^127\.|^10\.|^192\.168\.|^\[?::1\]?$/.test(u.hostname)) return null;
    return appBaseUrl.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export type HomeLinks = { site: string | null; miniApp: string | null };

export function homeLinks(env: { APP_BASE_URL: string; TELEGRAM_BOT_USERNAME: string; TMA_SHORT_NAME: string }): HomeLinks {
  const site = publicSiteUrl(env.APP_BASE_URL);
  return { site, miniApp: site ? `https://t.me/${env.TELEGRAM_BOT_USERNAME}/${env.TMA_SHORT_NAME}` : null };
}

const name = (firstName: string | undefined) => escapeHtml((firstName ?? '').trim().slice(0, 32) || 'игрок');

/* ------------------------------ Игрок ------------------------------ */

export function playerHomeText(firstName: string | undefined, notes: { requeued: number; resumed: number }): string {
  const lines = [
    `${bold('NEVERMORE')}  ·  турниры PUBG Mobile`,
    '',
    `${name(firstName)}, привет! Я помогаю командам на турнирах:`,
    '',
    `🏆  ${bold('Регистрация в стадию')}`,
    'Команда прошла дальше — пришлю приглашение, группу выберете кнопкой.',
    '',
    `🔑  ${bold('ID и пароль лобби')}`,
    'Капитанам — в личку перед стартом матча.',
    '',
    `✅  ${bold('Пруфы')}`,
    'Проверяю подписки состава прямо в теме турнира.',
    '',
    '<i>Не удаляйте этот чат — иначе я не смогу написать вам перед игрой.</i>',
  ];
  const extra: string[] = [];
  if (notes.requeued > 0) extra.push(`📬 Доставляю сообщения, которые ждали вас: ${notes.requeued}`);
  if (notes.resumed > 0) extra.push(`⏳ Досчитываю заявки на пруфы с вашим участием: ${notes.resumed}`);
  return extra.length ? [...lines, '', ...extra].join('\n') : lines.join('\n');
}

export function playerHomeKeyboard(links: HomeLinks): InlineKeyboard {
  const rows: InlineKeyboard = [];
  if (links.miniApp) rows.push([{ text: '📱 Открыть приложение', url: links.miniApp }]);
  rows.push([
    { text: '🎁 Адвент', callback_data: 'adv:g' },
    { text: '❔ Как сдать пруф', callback_data: 'hm:proof' },
  ]);
  if (links.site) rows.push([{ text: '📅 Расписание турниров', url: `${links.site}/schedule` }]);
  return rows;
}

export function playerHelpText(): string {
  return [
    bold('Что умеет бот'),
    '',
    `${bold('Капитану')}`,
    '• Приглашение в стадию приходит сюда. Выберите группу кнопкой — занятость видна сразу.',
    '• Не успеваете сыграть — «Не сможем сыграть» в приглашении: место уйдёт резерву.',
    '• ID и пароль лобби приходят в личку перед стартом.',
    '',
    `${bold('Пруфы')} — в теме пруфов турнира:`,
    pre('НАЗВАНИЕ КОМАНДЫ\n@игрок1\n@игрок2\n@игрок3\n@игрок4'),
    'Каждый игрок должен хотя бы раз нажать «Старт» у бота.',
    '',
    `${bold('Команды')}`,
    '/app — приложение: регистрация, матчи, профиль',
    '/advent — новогодний календарь с подарками',
  ].join('\n');
}

export function proofHowToText(): string {
  return [
    bold('Как сдать пруф'),
    '',
    '1. Каждый игрок состава нажимает «Старт» у этого бота.',
    '2. Капитан пишет в теме пруфов турнира название команды и игроков — каждого с новой строки:',
    pre('NEVERMORE\n@player_one\n@player_two\n@player_three\n@player_four'),
    '3. Я отвечу отчётом: кто подписан на нужные каналы, а кого не хватает.',
    '',
    'Нет @ника — отметьте игрока через упоминание (выберите его из списка участников).',
  ].join('\n');
}

export function appUnavailableText(): string {
  return 'Приложение заработает, когда сайт турниров будет опубликован. Пока всё доступно здесь, в чате: приглашения, лобби, пруфы и /advent.';
}

/* --------------------------- Организатор --------------------------- */

export function organizerHomeText(firstName: string | undefined, notes: { requeued: number; resumed: number }): string {
  const lines = [
    `${bold('NEVERMORE')}  ·  кабинет организатора`,
    '',
    `${name(firstName)}, Telegram привязан к вашему аккаунту.`,
    '',
    `${bold('В чате турнира')}  <i>(нужны права администратора чата)</i>`,
    '/teamlist — список команд группы в этой теме',
    '/id — тема для ID и паролей · /id ROOM PASS — отправить',
    '/proof @канал min=4 — принимать пруфы в теме',
    '/autoreg — засчитанные пруфы сразу в группу',
    '/recheck — перепроверить составы',
    '/results — итоги игр в эту тему (автопост)',
    '/clear 30 — удалить последние 30 сообщений темы',
    '/payments — тема для оплат слотов (закрытая группа)',
    '/status — что привязано к теме',
    '',
    `${bold('В теме тимлиста')}  <i>(просто сообщением)</i>`,
    `${code('4 Название | ТЕГ | @кеп')} — в слот 4 · ${code('-4')} — убрать`,
    `${code('+v 4')} / ${code('-v 4')} — VIP`,
    '',
    `${bold('Здесь, в личке')}`,
    '/template — шаблоны сообщений (премиум-эмодзи)',
    '/panel — ссылка на панель',
    '/unlink — отвязать Telegram',
  ];
  const extra: string[] = [];
  if (notes.requeued > 0) extra.push(`📬 Доставляю отложенные сообщения: ${notes.requeued}`);
  if (notes.resumed > 0) extra.push(`⏳ Досчитываю заявки на пруфы: ${notes.resumed}`);
  return extra.length ? [...lines, '', ...extra].join('\n') : lines.join('\n');
}

export function organizerHomeKeyboard(links: HomeLinks): InlineKeyboard {
  const rows: InlineKeyboard = [];
  if (links.site) rows.push([{ text: '🛠 Открыть панель', url: `${links.site}/panel` }]);
  if (links.miniApp) rows.push([{ text: '📱 Приложение', url: links.miniApp }]);
  rows.push([{ text: '❔ Как настроить чат', callback_data: 'hm:chat' }]);
  return rows;
}

export function organizerChatSetupText(): string {
  return [
    bold('Как настроить чат турнира'),
    '',
    '1. Добавьте бота в чат и сделайте администратором (удаление сообщений, закрепление).',
    '2. В теме для списков отправьте /teamlist и выберите группу — список будет обновляться сам.',
    '3. В теме для лобби отправьте /id и выберите группу. Дальше /id ROOM PASS — сообщение с паролем я удалю сразу.',
    `4. В теме пруфов: ${code('/proof @канал1 @канал2 min=2 recheck=30')} — бот должен быть админом каналов.`,
    '5. Там же /autoreg → группа: засчитанные команды встанут в тимлист сами.',
    '6. В @BotFather: /setprivacy → Disable. Тогда я вижу игроков в чате (им не нужно нажимать «Старт») и могу чистить темы через /clear.',
    '',
    'Команды работают только у вас: аккаунт привязан, вы админ чата и у вас есть права в турнире.',
  ].join('\n');
}

/** Справка в группе (только организаторам; остальным бот в группе не отвечает). */
export function groupHelpText(isManager: boolean): string {
  if (!isManager) return proofHowToText();
  return [
    bold('Команды организатора'),
    '/teamlist — список команд группы',
    '/id — тема для ID и паролей · /id ROOM PASS',
    '/proof @канал min=4 — пруфы · /recheck',
    '/autoreg — авторегистрация в группу',
    '/results — итоги игр в эту тему',
    '/clear 30 — очистить тему (или ответом на сообщение)',
    '/status — привязки этой темы',
    '',
    `В теме тимлиста: ${code('4 Название | ТЕГ | @кеп')}, ${code('-4')}, ${code('+v 4')}, ${code('-v 4')}`,
  ].join('\n');
}

/* ------------------------------ Меню ------------------------------ */

export type BotCommand = { command: string; description: string };

export const PLAYER_PRIVATE_COMMANDS: readonly BotCommand[] = [
  { command: 'start', description: 'Главное меню' },
  { command: 'app', description: 'Приложение: регистрация, матчи, профиль' },
  { command: 'settings', description: 'Куда присылать регистрацию' },
  { command: 'advent', description: 'Новогодний адвент' },
  { command: 'help', description: 'Что умеет бот' },
];

export const ORGANIZER_PRIVATE_COMMANDS: readonly BotCommand[] = [
  { command: 'start', description: 'Кабинет организатора' },
  { command: 'panel', description: 'Ссылка на панель' },
  { command: 'newtour', description: 'Создать турнир' },
  { command: 'transfer', description: 'Перенести турнир из анонса' },
  { command: 'app', description: 'Приложение' },
  { command: 'advent', description: 'Новогодний адвент' },
  { command: 'help', description: 'Как настроить чат турнира' },
  { command: 'template', description: 'Шаблоны сообщений' },
  { command: 'unlink', description: 'Отвязать Telegram' },
];

/** Видят только администраторы групп; у обычных участников меню команд в группе пустое. */
export const GROUP_ADMIN_COMMANDS: readonly BotCommand[] = [
  { command: 'teamlist', description: 'Список команд группы в этой теме' },
  { command: 'reglink', description: 'Ссылки на регистрацию' },
  { command: 'id', description: 'ID и пароль лобби' },
  { command: 'proof', description: 'Принимать пруфы в этой теме' },
  { command: 'recheck', description: 'Перепроверить составы' },
  { command: 'autoreg', description: 'Авторегистрация в группу' },
  { command: 'results', description: 'Итоги игр в эту тему' },
  { command: 'clear', description: 'Очистить тему' },
  { command: 'payments', description: 'Оплаты слотов в этой теме' },
  { command: 'status', description: 'Что привязано к теме' },
];
