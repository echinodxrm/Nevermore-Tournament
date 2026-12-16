import type { PlatformAction } from '@/features/roles/permissions.policy';

export type NavItem = { href: string; label: string; icon: NavIcon; requires?: PlatformAction };
export type NavIcon = 'home' | 'trophy' | 'calendar' | 'users' | 'session' | 'table' | 'proof' | 'profile' | 'accounts' | 'audit' | 'points' | 'pulse' | 'image' | 'gift' | 'clock' | 'news' | 'ban' | 'rating' | 'megaphone';

export const siteConfig = {
  name: 'Nevermore',
  tagline: 'Турниры PUBG Mobile',
  timezone: 'Europe/Moscow',
  publicMenu: [
    { href: '/', label: 'Главная', icon: 'home' },
    { href: '/schedule', label: 'Расписание', icon: 'calendar' },
    { href: '/events', label: 'Турниры', icon: 'trophy' },
    { href: '/rating', label: 'Рейтинг', icon: 'rating' },
    { href: '/teams', label: 'Команды', icon: 'users' },
    { href: '/news', label: 'Новости', icon: 'news' },
  ] satisfies NavItem[],
  /** Телефон: 5 вкладок; новости — блоком на главной и в турнире. */
  publicMobileMenu: [
    { href: '/', label: 'Главная', icon: 'home' },
    { href: '/schedule', label: 'Расписание', icon: 'calendar' },
    { href: '/events', label: 'Турниры', icon: 'trophy' },
    { href: '/rating', label: 'Рейтинг', icon: 'rating' },
    { href: '/teams', label: 'Команды', icon: 'users' },
  ] satisfies NavItem[],
  /** Десктоп: все 7 разделов в боковой панели. */
  panelMenu: [
    { href: '/panel', label: 'Главная', icon: 'home' },
    { href: '/panel/tournaments', label: 'Турниры', icon: 'trophy' },
    { href: '/panel/schedule', label: 'Расписание', icon: 'calendar' },
    { href: '/panel/teams', label: 'Команды', icon: 'users' },
    { href: '/panel/sessions', label: 'Сессии', icon: 'session' },
    { href: '/panel/tables', label: 'Таблицы', icon: 'table' },
    { href: '/panel/proofs', label: 'Пруфы', icon: 'proof' },
  ] satisfies NavItem[],
  /** Телефон: 5 вкладок; «Расписание» и «Команды» — подвкладки «Турниров» (решение владельца). */
  panelMobileMenu: [
    { href: '/panel', label: 'Главная', icon: 'home' },
    { href: '/panel/tournaments', label: 'Турниры', icon: 'trophy' },
    { href: '/panel/sessions', label: 'Сессии', icon: 'session' },
    { href: '/panel/tables', label: 'Таблицы', icon: 'table' },
    { href: '/panel/proofs', label: 'Пруфы', icon: 'proof' },
  ] satisfies NavItem[],
  panelTournamentsSubmenu: [
    { href: '/panel/tournaments', label: 'Турниры', icon: 'trophy' },
    { href: '/panel/schedule', label: 'Расписание', icon: 'calendar' },
    { href: '/panel/teams', label: 'Команды', icon: 'users' },
  ] satisfies NavItem[],
  panelAccountMenu: [
    { href: '/panel/profile', label: 'Профиль', icon: 'profile' },
    { href: '/panel/points', label: 'Шаблоны очков', icon: 'points', requires: 'tournament.create' },
    { href: '/panel/news', label: 'Новости', icon: 'news', requires: 'news.manage' },
    { href: '/panel/bans', label: 'Бан-лист', icon: 'ban', requires: 'bans.manage' },
    { href: '/panel/broadcasts', label: 'Рассылки', icon: 'megaphone', requires: 'broadcasts.platform' },
    { href: '/panel/community', label: 'Поиск команды', icon: 'users', requires: 'community.moderate' },
    { href: '/panel/schedule-templates', label: 'Шаблоны времени', icon: 'clock', requires: 'tournament.create' },
    { href: '/panel/transfer', label: 'Перенос турнира', icon: 'trophy', requires: 'tournament.create' },
    { href: '/panel/headers', label: 'Шапки', icon: 'image', requires: 'tournament.create' },
    { href: '/panel/templates', label: 'Шаблоны таблиц', icon: 'table', requires: 'tournament.create' },
    { href: '/panel/bot-templates', label: 'Шаблоны бота', icon: 'megaphone', requires: 'tournament.create' },
    { href: '/panel/accounts', label: 'Аккаунты', icon: 'accounts', requires: 'accounts.manage' },
    { href: '/panel/audit', label: 'Журнал действий', icon: 'audit', requires: 'audit.view_all' },
    { href: '/panel/advent', label: 'Адвент', icon: 'gift', requires: 'advent.manage' },
    { href: '/panel/appearance', label: 'Оформление', icon: 'image', requires: 'site.appearance' },
    { href: '/panel/ads', label: 'Реклама', icon: 'megaphone', requires: 'site.appearance' },
    { href: '/panel/system', label: 'Здоровье системы', icon: 'pulse', requires: 'system.health.view' },
  ] satisfies NavItem[],
} as const;

/** Подпись пункта публичного меню на языке страницы (словарь nav). */
export function publicNavLabel(href: string, nav: { home: string; schedule: string; events: string; rating: string; teams: string; news: string }): string {
  const map: Record<string, string> = { '/': nav.home, '/schedule': nav.schedule, '/events': nav.events, '/rating': nav.rating, '/teams': nav.teams, '/news': nav.news };
  return map[href] ?? href;
}

/** Активна ли ссылка навигации. Подвкладки «Турниров» подсвечивают «Турниры» в мобильном меню. */
export function isNavActive(pathname: string, href: string, mobileGrouping = false): boolean {
  if (href === '/' || href === '/panel') return pathname === href;
  if (mobileGrouping && href === '/panel/tournaments') {
    return ['/panel/tournaments', '/panel/schedule', '/panel/teams'].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
