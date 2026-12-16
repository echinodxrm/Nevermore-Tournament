/**
 * Явная матрица прав (раздел 4). Никаких проверок роли «на глаз» в остальном коде:
 * везде используются can() / canInTournament() отсюда.
 */
export const APP_ROLES = ['owner', 'organizer', 'judge', 'manager', 'assistant'] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const STAFF_ROLES = ['judge', 'manager', 'assistant'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Платформенные действия (не привязаны к турниру). */
export const PLATFORM_ACTIONS = [
  'panel.enter',
  'tournament.create',
  'accounts.manage',
  'audit.view_all',
  'points_template.global.manage',
  'system.health.view',
  'site.appearance',
  'media.manage',
  'advent.manage',
  'news.manage',
  'news.platform',
  'bans.manage',
  'bans.platform',
  'broadcasts.platform',
  'community.moderate',
  'team_library.edit',
  'profile.manage',
] as const;
export type PlatformAction = (typeof PLATFORM_ACTIONS)[number];

/** Действия внутри конкретного турнира. */
export const TOURNAMENT_ACTIONS = [
  'tournament.view',
  'tournament.edit',
  'tournament.delete',
  'tournament.publish',
  'staff.manage',
  'stages.edit',
  'slots.edit',
  'results.edit',
  'proofs.review',
  'disputes.review',
  'lobby.edit',
  'roster.replace',
  'telegram.publish',
  'telegram.broadcast',
  'audit.view',
  'team_contacts.view',
  /** Оплаты слотов (деньги и чеки) — только владелец турнира (и владелец площадки) */
  'payments.manage',
] as const;
export type TournamentAction = (typeof TOURNAMENT_ACTIONS)[number];

/** Права, которые организатор может выдать помощнику точечно (совпадает с CHECK в tournament_staff). */
export const ASSISTANT_GRANTABLE = [
  'results.edit',
  'slots.edit',
  'proofs.review',
  'disputes.review',
  'lobby.edit',
  'roster.replace',
  'telegram.publish',
] as const satisfies readonly TournamentAction[];
export type AssistantPermission = (typeof ASSISTANT_GRANTABLE)[number];

const PLATFORM_MATRIX: Record<PlatformAction, readonly AppRole[]> = {
  'panel.enter': ['owner', 'organizer', 'judge', 'manager', 'assistant'],
  'tournament.create': ['owner', 'organizer'],
  'accounts.manage': ['owner'],
  'audit.view_all': ['owner'],
  'points_template.global.manage': ['owner'],
  'system.health.view': ['owner'],
  'site.appearance': ['owner'],
  /** Удаление шапок из библиотеки и очистка неиспользуемых — только владелец платформы */
  'media.manage': ['owner'],
  /** Новогодний адвент — общий для платформы, настраивает владелец */
  'advent.manage': ['owner'],
  /** Новости своих турниров — организаторы; общие новости площадки и закрепление — владелец */
  'news.manage': ['owner', 'organizer'],
  'news.platform': ['owner'],
  /** Бан-лист: свой у организатора (его турниры), общий площадки — у владельца */
  'bans.manage': ['owner', 'organizer'],
  'bans.platform': ['owner'],
  /** Рассылка всем, кто писал боту, — только владелец площадки */
  'broadcasts.platform': ['owner'],
  /** Модерация объявлений «поиск команды» */
  'community.moderate': ['owner'],
  'team_library.edit': ['owner', 'organizer'],
  'profile.manage': ['owner', 'organizer', 'judge', 'manager', 'assistant'],
};

/** Что судья может по умолчанию в назначенном турнире. */
const JUDGE_DEFAULT: readonly TournamentAction[] = [
  'tournament.view',
  'results.edit',
  'proofs.review',
  'disputes.review',
  'roster.replace',
];

/**
 * Что менеджер может по умолчанию: регистрация (окна, допуск), слоты, пруфы, ID и пароль,
 * замены, публикации и рассылки в Telegram, журнал. Результаты и очки — нет (это судья).
 */
const MANAGER_DEFAULT: readonly TournamentAction[] = [
  'tournament.view',
  'stages.edit',
  'slots.edit',
  'proofs.review',
  'lobby.edit',
  'roster.replace',
  'telegram.publish',
  'telegram.broadcast',
  'audit.view',
];

/** Действия, которые требуют активной подписки владельца турнира (SEC-5). */
export const SUBSCRIPTION_GATED: ReadonlySet<PlatformAction | TournamentAction> = new Set([
  'tournament.create',
  'telegram.broadcast',
]);

/**
 * SEC-22: управление аккаунтами и подписками доступно только при входе по паролю в браузере,
 * не из Mini App.
 */
export const PASSWORD_ONLY_ACTIONS: ReadonlySet<PlatformAction> = new Set(['accounts.manage', 'points_template.global.manage']);

export type Actor = { id: string; role: AppRole; isActive: boolean; authMethod?: 'password' | 'tma' };

export type TournamentContext = {
  ownerId: string;
  staff: { role: StaffRole; permissions: readonly string[] } | null;
};

export function can(actor: Actor, action: PlatformAction): boolean {
  if (!actor.isActive) return false;
  if (PASSWORD_ONLY_ACTIONS.has(action) && (actor.authMethod ?? 'password') !== 'password') return false;
  return PLATFORM_MATRIX[action].includes(actor.role);
}

export function canInTournament(actor: Actor, action: TournamentAction, ctx: TournamentContext): boolean {
  if (!actor.isActive) return false;
  if (actor.role === 'owner') return true;
  if (actor.role === 'organizer' && ctx.ownerId === actor.id) return true;
  if (!ctx.staff) return false;
  if (ctx.staff.role === 'judge') return JUDGE_DEFAULT.includes(action);
  if (ctx.staff.role === 'manager') return MANAGER_DEFAULT.includes(action);
  // assistant: просмотр + только явно выданные права
  if (action === 'tournament.view') return true;
  return (ASSISTANT_GRANTABLE as readonly string[]).includes(action) && ctx.staff.permissions.includes(action);
}

export function isAssistantPermission(value: string): value is AssistantPermission {
  return (ASSISTANT_GRANTABLE as readonly string[]).includes(value);
}

/**
 * Решение владельца платформы: контакты капитанов (@username, Telegram ID) видят только
 * владелец платформы, организатор турнира, где команда участвует, и автор карточки команды.
 */
export function canViewTeamContacts(
  actor: Actor,
  team: { createdBy: string | null; tournamentOwnerIds: readonly string[] },
): boolean {
  if (!actor.isActive) return false;
  if (actor.role === 'owner') return true;
  if (actor.role !== 'organizer') return false;
  return team.createdBy === actor.id || team.tournamentOwnerIds.includes(actor.id);
}

/**
 * Карточка команды общей библиотеки (название, тег, алиасы, логотип, капитаны): тот же круг,
 * что видит контакты, — владелец платформы, автор карточки и организатор турнира, где команда
 * стоит в слоте. Остальные организаторы пользуются командой, но не меняют чужую карточку.
 */
export function canEditTeam(actor: Actor, team: { createdBy: string | null; tournamentOwnerIds: readonly string[] }): boolean {
  return can(actor, 'team_library.edit') && canViewTeamContacts(actor, team);
}

/** Удалить карточку из библиотеки: только владелец платформы или автор (и только неиспользуемую). */
export function canDeleteTeam(actor: Actor, team: { createdBy: string | null }): boolean {
  if (!can(actor, 'team_library.edit')) return false;
  return actor.role === 'owner' || team.createdBy === actor.id;
}

export const ROLE_LABELS: Record<AppRole, string> = {
  owner: 'Владелец',
  organizer: 'Организатор',
  judge: 'Судья',
  manager: 'Менеджер',
  assistant: 'Помощник',
};

export const ASSISTANT_PERMISSION_LABELS: Record<AssistantPermission, string> = {
  'results.edit': 'Ввод результатов',
  'slots.edit': 'Слоты и команды',
  'proofs.review': 'Проверка пруфов',
  'disputes.review': 'Жалобы',
  'lobby.edit': 'ID и пароль лобби',
  'roster.replace': 'Замены игроков',
  'telegram.publish': 'Публикации в Telegram',
};
