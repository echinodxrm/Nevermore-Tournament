/**
 * Словари публичных страниц (ТЗ 2.4): русский — основной, английский — для зрителей из-за рубежа.
 * Панель организатора, бот и Mini App — только на русском. Чистый модуль: импортируется и
 * сервером, и клиентскими компонентами; английский обязан повторять форму русского (тип Dict).
 */

export const LOCALES = ['ru', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export function pluralRuForms(n: number, forms: readonly [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}
const ruN = (forms: readonly [string, string, string]) => (n: number) => `${n} ${pluralRuForms(n, forms)}`;
const enN = (one: string, many: string) => (n: number) => `${n} ${n === 1 ? one : many}`;

function agoText(locale: 'ru' | 'en', iso: string, now: Date = new Date()): string {
  const m = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (locale === 'en') {
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    return m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
  }
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  return m < 1440 ? `${Math.floor(m / 60)} ч назад` : `${Math.floor(m / 1440)} дн назад`;
}

const ru = {
  intl: 'ru-RU',
  msk: 'МСК',
  nav: {
    home: 'Главная',
    schedule: 'Расписание',
    events: 'Турниры',
    rating: 'Рейтинг',
    teams: 'Команды',
    news: 'Новости',
    main: 'Основное меню',
    toHome: 'Nevermore — на главную',
    organizers: 'Организаторам',
  },
  footer: {
    about: 'Турниры PUBG Mobile: регистрация команд, группы, таблицы и результаты. Время на сайте — московское.',
    viewers: 'Зрителям',
    organizers: 'Организаторам',
    features: 'Возможности площадки',
    panel: 'Вход в панель',
    advent: 'Адвент-календарь',
    language: 'Язык',
  },
  common: {
    loadError: 'Не удалось загрузить страницу. Проверьте соединение и попробуйте ещё раз.',
    timeTbd: 'Время уточняется',
    timeNotSet: 'Время не назначено',
    datesTbd: 'Даты уточняются',
    from: (d: string) => `с ${d}`,
    until: (d: string) => `до ${d}`,
    yourTime: (s: string) => `у вас ${s}`,
    game: (n: number) => `игра ${n}`,
    Game: (n: number) => `Игра ${n}`,
    games: ruN(['игра', 'игры', 'игр']),
    kills: ruN(['килл', 'килла', 'киллов']),
    teams: ruN(['команда', 'команды', 'команд']),
    tournaments: ruN(['турнир', 'турнира', 'турниров']),
    groups: ruN(['группа', 'группы', 'групп']),
    minutes: ruN(['минуту', 'минуты', 'минут']),
    hours: ruN(['час', 'часа', 'часов']),
    seats: (filled: number, capacity: number) => `${filled}/${capacity} мест`,
    final: 'Финал',
    updated: 'обновлено',
    slot: 'слот',
  },
  status: {
    tournament: { upcoming: 'Скоро', live: 'Идёт', finished: 'Завершён' },
    match: { scheduled: 'Запланирован', live: 'Идёт', finished: 'Завершён', postponed: 'Перенесён' },
    stage: { registration: 'Принимает заявки', confirmation: 'Подтверждения', running: 'Идёт', finished: 'Завершён' },
    group: { draft: 'Черновик', collecting: 'Сбор команд', confirming: 'Подтверждения', ready: 'Готова', running: 'Идёт', finished: 'Завершена' },
    phase: { registration: 'Регистрация', upcoming: 'Скоро', live: 'Live', awaiting: 'Ждут итогов', finished: 'Завершён' },
  },
  countdown: { live: 'Игра идёт', label: (d: number, h: number, m: number) => `До старта ${d ? `${d} д ` : ''}${h} ч ${m} мин`, d: 'дн', h: 'ч', m: 'мин', s: 'сек' },
  hero: {
    liveNow: 'В эфире сейчас',
    next: 'Следующая игра',
    openTournament: 'Открыть турнир',
    schedule: 'Расписание',
    tournaments: 'Турниры',
    emptyLead: 'Регистрация команд, группы, таблицы и результаты в одном месте. Ближайших игр пока нет — загляните в список турниров.',
    browse: 'Смотреть турниры',
  },
  home: {
    ticker: 'Сейчас на площадке',
    tickerLive: 'В эфире',
    tickerReg: 'Регистрация',
    tickerNews: 'Новость',
    tickerLiveText: (t: string, g: string, n: number) => `${t}: ${g}, игра ${n}`,
    tickerRegText: (t: string, free: number, cap: number) => `${t}: свободно ${free} из ${cap}`,
    statsLabel: 'Площадка в цифрах',
    statTournaments: (n: number) => pluralRuForms(n, ['турнир', 'турнира', 'турниров']),
    statLive: 'идут сейчас',
    statOpen: 'с открытой регистрацией',
    statTeams: (n: number) => pluralRuForms(n, ['команда', 'команды', 'команд']),
    nextGames: 'Ближайшие игры',
    allSchedule: 'Всё расписание',
    noOtherGames: 'Других игр пока нет',
    noOtherGamesHint: 'Расписание появится, когда организаторы назначат время групп.',
    tournaments: 'Турниры',
    allTournaments: 'Все турниры',
    noTournaments: 'Опубликованных турниров пока нет',
    noTournamentsHint: 'Следите за анонсами в Telegram-канале организатора.',
    news: 'Новости',
    allNews: 'Все новости',
    teams: 'Команды',
    allTeams: 'Все команды',
  },
  card: {
    soon: 'вот-вот',
    inMinutes: (n: number) => `через ${n} ${pluralRuForms(n, ['минуту', 'минуты', 'минут'])}`,
    inHours: (n: number) => `через ${n} ${pluralRuForms(n, ['час', 'часа', 'часов'])}`,
    nextGroup: 'Ближайшая группа',
  },
  gauge: { over: (f: number, c: number) => `Перевес: ${f}/${c}`, full: (f: number, c: number) => `Мест нет, ${f}/${c}`, free: (left: number, c: number) => `Свободно ${left} из ${c}` },
  events: {
    title: 'Турниры',
    hint: 'Открытые регистрации, идущие турниры и архив: группы, расписание, таблицы и прогноз к концу стадии.',
    search: 'Поиск турнира',
    searchPlaceholder: 'Название или формат',
    find: 'Найти',
    statusNav: 'Статус турнира',
    all: 'Все',
    stageNav: 'Текущая стадия',
    anyStage: 'Любая стадия',
    empty: 'Опубликованных турниров пока нет',
    emptyHint: 'Как только организатор опубликует турнир, он появится здесь.',
    noMatch: 'Под эти фильтры турниров нет',
    noMatchHint: 'Снимите часть фильтров или поищите по другому названию.',
    reset: 'Сбросить фильтры',
  },
  event: {
    stream: 'Трансляция',
    streamOpen: 'Открыть трансляцию',
    notFound: 'Турнир не найден',
    dates: 'Даты',
    teams: 'Команд',
    format: 'Формат',
    prize: 'Призовой фонд',
    nextGames: 'Ближайшие игры',
    news: 'Новости турнира',
    stages: 'Стадии и группы',
    stagesNav: 'Стадии турнира',
    noStages: 'Стадии ещё не созданы',
    noStagesHint: 'Организатор добавит группы перед началом турнира.',
    howPoints: 'Как считаются очки',
    pointsRule: (placement: string, kill: string, tiebreak: string) => `Места: ${placement}. Килл = ${kill}. При равенстве: ${tiebreak}.`,
    groupsLater: 'Группы появятся позже.',
    played: (a: number, b: number) => `Сыграно ${a} из ${b}`,
    forecastNote: 'справа — прогноз к концу стадии',
    groupTable: (g: string) => `Таблица группы ${g}`,
    confirmed: 'Подтверждено',
    confirmedTitle: 'Капитан подтвердил участие',
    noTeams: 'Команды ещё не распределены.',
    live: 'идёт',
  },
  standings: {
    team: 'Команда',
    wwcdTitle: 'Победы в играх (1 место)',
    place: 'Места',
    placeTitle: 'Очки за места',
    kills: 'Киллы',
    killsTitle: 'Очки за киллы',
    total: 'Очки',
    totalTitle: 'Набрано сейчас',
    forecast: 'Прогноз',
    forecastTitle: 'Прогноз к концу стадии: темп команды × оставшиеся игры',
    replaced: ', заменена',
    tie: ', ничья — нужно решение судьи',
    wins: 'Победы в играх',
  },
  records: {
    label: 'Рекорды стадии',
    team_kills_game: () => 'Киллов за игру',
    team_points_game: () => 'Очков за игру',
    top_streak: (top: number) => `Игр подряд в топ-${top}`,
  },
  schedule: {
    title: 'Расписание',
    hint: 'Время указано по Москве (МСК). Если вы в другом часовом поясе, рядом показано ваше время.',
    period: 'Период',
    today: 'Сегодня',
    tomorrow: 'Завтра',
    week: 'Неделя',
    empty: 'Матчей в этот период нет',
    emptyHint: 'Попробуйте другой период или загляните в список турниров.',
  },
  teams: {
    title: 'Команды',
    hint: 'Команды, которые участвуют в опубликованных турнирах.',
    empty: 'Команд пока нет',
    emptyHint: 'Команды появятся, когда организатор распределит их по группам.',
    notFound: 'Команда не найдена',
    history: 'Участие в турнирах',
    noHistory: 'Пока без турниров',
    noHistoryHint: 'Команда появится здесь, когда организатор поставит её в группу опубликованного турнира.',
    rankOf: (total: number) => `в рейтинге из ${total}`,
    note: 'Статистика — по опубликованным играм. Надёжность: доля игр, в которых команда вышла в лобби.',
  },
  stats: {
    reliability: 'Надёжность',
    fewGames: 'Мало игр для оценки — появится после четырёх.',
    reliabilityText: (played: number, total: number, noShows: number) =>
      `Вышла в лобби в ${played} из ${total} ${pluralRuForms(total, ['игры', 'игр', 'игр'])}${noShows ? `, ${noShows} ${pluralRuForms(noShows, ['неявка', 'неявки', 'неявок'])} на стадию` : ''}.`,
    games: (n: number) => pluralRuForms(n, ['игра', 'игры', 'игр']),
    top3: 'в топ-3',
    avgPlace: 'среднее место',
    killsPerGame: 'киллов за игру',
    finals: (n: number) => pluralRuForms(n, ['финал', 'финала', 'финалов']),
    decimal: ',',
  },
  rating: {
    title: 'Рейтинг',
    hint: 'Очки и киллы команд по опубликованным играм всех открытых турниров площадки. Очки считаются по правилам каждой стадии — так же, как в таблицах турниров.',
    view: 'Вид рейтинга',
    month: 'Финалы месяца',
    allTime: 'За всё время',
    archive: 'Архив и зал славы',
    allTournaments: 'Все турниры',
    finalsOnly: 'Только финальные стадии',
    monthNote: (m: string) => `Финальные стадии за ${m} (по Москве). В начале следующего месяца таблица уходит в архив.`,
    empty: 'Пока пусто',
    emptyMonth: 'В этом месяце ещё не опубликовано ни одной игры финала.',
    emptyAll: 'Рейтинг появится после первых опубликованных игр.',
    order: 'Порядок: очки, затем киллы, WWCD и меньшее число игр. Неявки не учитываются.',
    archiveEmpty: 'Архив пуст',
    archiveEmptyHint: 'Первый месяц попадёт сюда, когда закончится.',
    hall: 'Зал славы',
    titles: (n: number, months: string) => `${n} ${pluralRuForms(n, ['победа', 'победы', 'побед'])} месяца: ${months}`,
    finalsOf: (m: string) => `Финалы: ${m}`,
    caption: 'Рейтинг команд',
    team: 'Команда',
    points: 'Очки',
    kills: 'Киллы',
    games: 'Игры',
    months: ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'],
  },
  ticket: {
    notFound: 'Билет не найден',
    slot: 'Слот',
    byMoscow: 'по Москве',
    noTime: 'Время старта ещё не назначено',
    map: (m: string) => `Карта: ${m}`,
    roster: 'Состав',
    lobbyNote: 'ID и пароль лобби капитан получит от бота перед стартом',
    copy: 'Скопировать ссылку',
    copied: 'Скопировано',
    share: 'Поделиться в Telegram',
  },
  news: {
    title: 'Новости',
    hint: 'Анонсы турниров, изменения расписания и итоги.',
    metaDescription: 'Анонсы турниров PUBG Mobile, изменения расписания и итоги.',
    empty: 'Новостей пока нет',
    emptyHint: 'Организаторы публикуют здесь анонсы и итоги турниров.',
    notFound: 'Новость не найдена',
    pinned: 'Важно',
    readMinutes: (n: number) => `${n} мин чтения`,
    tournament: 'Турнир',
    groupsAndTables: 'Группы и таблицы',
    more: 'Ещё новости',
  },
  community: {
    title: 'Поиск команды',
    hint: 'Игроки ищут команды, команды — игроков. Откликнуться можно в приложении бота: автор получит ваш ник в Telegram. Контакты здесь не публикуются.',
    all: 'Все',
    players: 'Ищут команду',
    teams: 'Ищут игроков',
    kindPlayer: 'Ищет команду',
    kindTeam: 'Ищут игроков',
    need: (n: number) => `нужно ${n}`,
    respond: 'Откликнуться в Telegram',
    post: 'Разместить объявление',
    empty: 'Объявлений пока нет',
    emptyHint: 'Разместите своё в приложении бота — раздел «Поиск».',
    responses: (n: number) => `откликов: ${n}`,
    ago: (iso: string) => agoText('ru', iso),
    roles: { igl: 'IGL', fragger: 'Фраггер', support: 'Саппорт', sniper: 'Снайпер', scout: 'Скаут', any: 'Любая роль' } as Record<string, string>,
    devices: { phone: 'Телефон', tablet: 'Планшет', emulator: 'Эмулятор' } as Record<string, string>,
    nav: 'Поиск команды',
  },
  notFound: {
    title: 'Вы вне зоны',
    text: 'Такой страницы нет, или организатор её скрыл. Возвращайтесь в безопасный круг.',
    home: 'На главную',
    events: 'Турниры',
  },
};

export type Dict = typeof ru;

const en: Dict = {
  intl: 'en-GB',
  msk: 'MSK',
  nav: {
    home: 'Home',
    schedule: 'Schedule',
    events: 'Tournaments',
    rating: 'Rankings',
    teams: 'Teams',
    news: 'News',
    main: 'Main menu',
    toHome: 'Nevermore — home',
    organizers: 'For organizers',
  },
  footer: {
    about: 'PUBG Mobile tournaments: team registration, groups, standings and results. All times are Moscow time.',
    viewers: 'For viewers',
    organizers: 'For organizers',
    features: 'Platform features',
    panel: 'Organizer panel',
    advent: 'Advent calendar',
    language: 'Language',
  },
  common: {
    loadError: 'Could not load the page. Check your connection and try again.',
    timeTbd: 'Time to be announced',
    timeNotSet: 'Time not set',
    datesTbd: 'Dates to be announced',
    from: (d: string) => `from ${d}`,
    until: (d: string) => `until ${d}`,
    yourTime: (s: string) => `your time ${s}`,
    game: (n: number) => `game ${n}`,
    Game: (n: number) => `Game ${n}`,
    games: enN('game', 'games'),
    kills: enN('kill', 'kills'),
    teams: enN('team', 'teams'),
    tournaments: enN('tournament', 'tournaments'),
    groups: enN('group', 'groups'),
    minutes: enN('minute', 'minutes'),
    hours: enN('hour', 'hours'),
    seats: (filled: number, capacity: number) => `${filled}/${capacity} slots`,
    final: 'Final',
    updated: 'updated',
    slot: 'slot',
  },
  status: {
    tournament: { upcoming: 'Upcoming', live: 'Live', finished: 'Finished' },
    match: { scheduled: 'Scheduled', live: 'Live', finished: 'Finished', postponed: 'Postponed' },
    stage: { registration: 'Registration', confirmation: 'Confirmation', running: 'Live', finished: 'Finished' },
    group: { draft: 'Draft', collecting: 'Collecting teams', confirming: 'Confirmation', ready: 'Ready', running: 'Live', finished: 'Finished' },
    phase: { registration: 'Registration', upcoming: 'Upcoming', live: 'Live', awaiting: 'Awaiting results', finished: 'Finished' },
  },
  countdown: { live: 'Game in progress', label: (d: number, h: number, m: number) => `Starts in ${d ? `${d} d ` : ''}${h} h ${m} min`, d: 'd', h: 'h', m: 'min', s: 'sec' },
  hero: {
    liveNow: 'Live now',
    next: 'Next game',
    openTournament: 'Open tournament',
    schedule: 'Schedule',
    tournaments: 'Tournaments',
    emptyLead: 'Team registration, groups, standings and results in one place. No upcoming games yet — check the tournament list.',
    browse: 'Browse tournaments',
  },
  home: {
    ticker: 'On the platform now',
    tickerLive: 'Live',
    tickerReg: 'Registration',
    tickerNews: 'News',
    tickerLiveText: (t: string, g: string, n: number) => `${t}: ${g}, game ${n}`,
    tickerRegText: (t: string, free: number, cap: number) => `${t}: ${free} of ${cap} slots open`,
    statsLabel: 'Platform in numbers',
    statTournaments: (n: number) => (n === 1 ? 'tournament' : 'tournaments'),
    statLive: 'live now',
    statOpen: 'open for registration',
    statTeams: (n: number) => (n === 1 ? 'team' : 'teams'),
    nextGames: 'Upcoming games',
    allSchedule: 'Full schedule',
    noOtherGames: 'No other games yet',
    noOtherGamesHint: 'The schedule appears once organizers set group times.',
    tournaments: 'Tournaments',
    allTournaments: 'All tournaments',
    noTournaments: 'No published tournaments yet',
    noTournamentsHint: 'Follow the organizer’s Telegram channel for announcements.',
    news: 'News',
    allNews: 'All news',
    teams: 'Teams',
    allTeams: 'All teams',
  },
  card: {
    soon: 'any moment',
    inMinutes: (n: number) => `in ${n} ${n === 1 ? 'minute' : 'minutes'}`,
    inHours: (n: number) => `in ${n} ${n === 1 ? 'hour' : 'hours'}`,
    nextGroup: 'Next group',
  },
  gauge: { over: (f: number, c: number) => `Overbooked: ${f}/${c}`, full: (f: number, c: number) => `Full, ${f}/${c}`, free: (left: number, c: number) => `${left} of ${c} slots open` },
  events: {
    title: 'Tournaments',
    hint: 'Open registrations, live tournaments and the archive: groups, schedule, standings and end-of-stage forecasts.',
    search: 'Search tournaments',
    searchPlaceholder: 'Name or format',
    find: 'Search',
    statusNav: 'Tournament status',
    all: 'All',
    stageNav: 'Current stage',
    anyStage: 'Any stage',
    empty: 'No published tournaments yet',
    emptyHint: 'Tournaments appear here as soon as an organizer publishes them.',
    noMatch: 'No tournaments match these filters',
    noMatchHint: 'Remove some filters or try a different name.',
    reset: 'Reset filters',
  },
  event: {
    stream: 'Live stream',
    streamOpen: 'Open the stream',
    notFound: 'Tournament not found',
    dates: 'Dates',
    teams: 'Teams',
    format: 'Format',
    prize: 'Prize pool',
    nextGames: 'Upcoming games',
    news: 'Tournament news',
    stages: 'Stages and groups',
    stagesNav: 'Tournament stages',
    noStages: 'No stages yet',
    noStagesHint: 'The organizer will add groups before the tournament starts.',
    howPoints: 'How points work',
    pointsRule: (placement: string, kill: string, tiebreak: string) => `Placement: ${placement}. Kill = ${kill}. Tiebreak: ${tiebreak}.`,
    groupsLater: 'Groups will appear later.',
    played: (a: number, b: number) => `${a} of ${b} games played`,
    forecastNote: 'right column — end-of-stage forecast',
    groupTable: (g: string) => `Standings of ${g}`,
    confirmed: 'Confirmed',
    confirmedTitle: 'Captain confirmed participation',
    noTeams: 'Teams have not been assigned yet.',
    live: 'live',
  },
  standings: {
    team: 'Team',
    wwcdTitle: 'Game wins (1st place)',
    place: 'Place',
    placeTitle: 'Placement points',
    kills: 'Elims',
    killsTitle: 'Kill points',
    total: 'Total',
    totalTitle: 'Points so far',
    forecast: 'Forecast',
    forecastTitle: 'End-of-stage forecast: team pace × remaining games',
    replaced: ', replaced',
    tie: ', tie — needs a referee decision',
    wins: 'Game wins',
  },
  records: {
    label: 'Stage records',
    team_kills_game: () => 'Kills in a game',
    team_points_game: () => 'Points in a game',
    top_streak: (top: number) => `Games in a row in top ${top}`,
  },
  schedule: {
    title: 'Schedule',
    hint: 'Times are Moscow time (MSK). If you are in another time zone, your local time is shown next to it.',
    period: 'Period',
    today: 'Today',
    tomorrow: 'Tomorrow',
    week: 'Week',
    empty: 'No games in this period',
    emptyHint: 'Try another period or check the tournament list.',
  },
  teams: {
    title: 'Teams',
    hint: 'Teams playing in published tournaments.',
    empty: 'No teams yet',
    emptyHint: 'Teams appear once organizers assign them to groups.',
    notFound: 'Team not found',
    history: 'Tournament history',
    noHistory: 'No tournaments yet',
    noHistoryHint: 'The team appears here once an organizer places it in a group of a published tournament.',
    rankOf: (total: number) => `in the rankings of ${total}`,
    note: 'Stats are based on published games. Reliability: share of games the team showed up for.',
  },
  stats: {
    reliability: 'Reliability',
    fewGames: 'Not enough games yet — shown after four.',
    reliabilityText: (played: number, total: number, noShows: number) =>
      `Showed up for ${played} of ${total} ${total === 1 ? 'game' : 'games'}${noShows ? `, ${noShows} stage ${noShows === 1 ? 'no-show' : 'no-shows'}` : ''}.`,
    games: (n: number) => (n === 1 ? 'game' : 'games'),
    top3: 'top-3 finishes',
    avgPlace: 'average place',
    killsPerGame: 'kills per game',
    finals: (n: number) => (n === 1 ? 'final' : 'finals'),
    decimal: '.',
  },
  rating: {
    title: 'Rankings',
    hint: 'Team points and kills across published games of all open tournaments. Points follow each stage’s own rules — exactly as in tournament standings.',
    view: 'Rankings view',
    month: 'Finals this month',
    allTime: 'All time',
    archive: 'Archive and hall of fame',
    allTournaments: 'All tournaments',
    finalsOnly: 'Final stages only',
    monthNote: (m: string) => `Final stages in ${m} (Moscow time). The table moves to the archive when the month ends.`,
    empty: 'Nothing here yet',
    emptyMonth: 'No final games have been published this month.',
    emptyAll: 'Rankings appear after the first published games.',
    order: 'Order: points, then kills, WWCD and fewer games. No-shows are not counted.',
    archiveEmpty: 'The archive is empty',
    archiveEmptyHint: 'The first month lands here when it ends.',
    hall: 'Hall of fame',
    titles: (n: number, months: string) => `${n} monthly ${n === 1 ? 'title' : 'titles'}: ${months}`,
    finalsOf: (m: string) => `Finals: ${m}`,
    caption: 'Team rankings',
    team: 'Team',
    points: 'Points',
    kills: 'Kills',
    games: 'Games',
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  },
  ticket: {
    notFound: 'Ticket not found',
    slot: 'Slot',
    byMoscow: 'Moscow time',
    noTime: 'Start time not set yet',
    map: (m: string) => `Map: ${m}`,
    roster: 'Roster',
    lobbyNote: 'The captain gets the lobby ID and password from the bot before the start',
    copy: 'Copy link',
    copied: 'Copied',
    share: 'Share on Telegram',
  },
  news: {
    title: 'News',
    hint: 'Tournament announcements, schedule changes and results.',
    metaDescription: 'PUBG Mobile tournament announcements, schedule changes and results.',
    empty: 'No news yet',
    emptyHint: 'Organizers post announcements and results here.',
    notFound: 'News not found',
    pinned: 'Important',
    readMinutes: (n: number) => `${n} min read`,
    tournament: 'Tournament',
    groupsAndTables: 'Groups and standings',
    more: 'More news',
  },
  community: {
    title: 'Find a team',
    hint: 'Players look for teams, teams look for players. Respond in the bot’s app: the author gets your Telegram username. No contacts are published here.',
    all: 'All',
    players: 'Looking for a team',
    teams: 'Looking for players',
    kindPlayer: 'Looking for a team',
    kindTeam: 'Looking for players',
    need: (n: number) => `${n} needed`,
    respond: 'Respond in Telegram',
    post: 'Post an ad',
    empty: 'No posts yet',
    emptyHint: 'Post yours in the bot’s app — the “Search” tab.',
    responses: (n: number) => `${n} ${n === 1 ? 'response' : 'responses'}`,
    ago: (iso: string) => agoText('en', iso),
    roles: { igl: 'IGL', fragger: 'Fragger', support: 'Support', sniper: 'Sniper', scout: 'Scout', any: 'Any role' } as Record<string, string>,
    devices: { phone: 'Phone', tablet: 'Tablet', emulator: 'Emulator' } as Record<string, string>,
    nav: 'Find a team',
  },
  notFound: {
    title: 'Out of the zone',
    text: 'This page does not exist, or the organizer hid it. Get back to the safe zone.',
    home: 'Home',
    events: 'Tournaments',
  },
};

export const DICTIONARIES: Record<Locale, Dict> = { ru, en };

export function getDictionary(locale: Locale): Dict {
  return DICTIONARIES[locale];
}

export function isLocale(v: unknown): v is Locale {
  return v === 'ru' || v === 'en';
}

/**
 * Язык публичных страниц: явный выбор (cookie) важнее браузера; по браузеру английский —
 * только если русского нет в списке, а английский стоит раньше прочих.
 */
export function pickLocale(cookie: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  if (isLocale(cookie)) return cookie;
  if (!acceptLanguage) return 'ru';
  const langs = acceptLanguage
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().toLowerCase().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { tag: tag ?? '', q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter((l) => l.tag)
    .sort((a, b) => b.q - a.q);
  const cis = ['ru', 'uk', 'be', 'kk', 'uz', 'ky', 'hy', 'az', 'ka', 'tg', 'tk', 'ro'];
  for (const l of langs) {
    const base = l.tag.split('-')[0] ?? '';
    if (cis.includes(base)) return 'ru';
    if (base === 'en') return 'en';
  }
  return langs.length > 0 ? 'en' : 'ru';
}

/** Публичные ли это страницы: панель, Mini App, API и служебное — всегда по-русски. */
export function isLocalizedPath(pathname: string): boolean {
  return !/^\/(panel|tma|api|overlay|login|media)(\/|$)/.test(pathname);
}

/** Дата/время в выбранном языке (часовой пояс по умолчанию — Москва). */
export function fmtDate(locale: Locale, iso: string, opts: Intl.DateTimeFormatOptions, timeZone = 'Europe/Moscow'): string {
  return new Date(iso).toLocaleString(DICTIONARIES[locale].intl, { ...opts, timeZone });
}

export function monthName(locale: Locale, month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${DICTIONARIES[locale].rating.months[m - 1] ?? ''} ${y}`;
}
