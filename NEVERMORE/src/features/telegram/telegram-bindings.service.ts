import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadGroupInTournament } from '@/features/stages/stages.service';
import { enqueueBotJob, ownerSubscriptionActive, PRIORITY } from '@/features/telegram/telegram-outbox.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

export type BindingPurpose = 'teamlist' | 'lobby' | 'proof' | 'results' | 'banner' | 'general';

export const PURPOSE_LABELS: Record<BindingPurpose, string> = {
  teamlist: 'Список команд',
  lobby: 'ID и пароль лобби',
  proof: 'Пруфы',
  results: 'Результаты',
  banner: 'Баннеры',
  general: 'Общая',
};

export type PanelBinding = {
  id: string;
  purpose: BindingPurpose;
  chatTitle: string | null;
  label: string | null;
  threadId: number | null;
  groupId: string | null;
  groupName: string | null;
  isActive: boolean;
  inactiveReason: string | null;
  createdAt: string;
  /** Ключ темы (чат + тема) — для выбора «куда перенести»; сам chat_id наружу не отдаётся */
  threadKey: string;
};

type BindingRow = {
  id: string;
  purpose: BindingPurpose;
  chat_id: number;
  chat_title: string | null;
  label: string | null;
  thread_id: number | null;
  group_id: string | null;
  is_active: boolean;
  inactive_reason: string | null;
  created_at: string;
  groups: { name: string } | null;
};

const COLUMNS = 'id, purpose, chat_id, chat_title, label, thread_id, group_id, is_active, inactive_reason, created_at, groups(name)';

function toPanel(r: BindingRow): PanelBinding {
  return {
    id: r.id,
    purpose: r.purpose,
    chatTitle: r.chat_title,
    label: r.label,
    threadId: r.thread_id,
    groupId: r.group_id,
    groupName: r.groups?.name ?? null,
    isActive: r.is_active,
    inactiveReason: r.inactive_reason,
    createdAt: r.created_at,
    threadKey: `${r.chat_id}:${r.thread_id ?? 0}`,
  };
}

export async function listBindings(user: SessionUser, tournamentId: string): Promise<PanelBinding[]> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const rows = unwrap(
    await getDb().from('tg_chat_bindings').select(COLUMNS).eq('tournament_id', tournamentId).order('created_at', { ascending: false }).limit(100),
    'bindings.list',
  ) as unknown as BindingRow[];
  return rows.map(toPanel);
}

export async function removeBinding(user: SessionUser, tournamentId: string, bindingId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  const removed = unwrap(
    await getDb().from('tg_chat_bindings').delete().eq('id', bindingId).eq('tournament_id', tournamentId).select('purpose, chat_id, thread_id'),
    'bindings.remove',
  ) as Array<{ purpose: string; chat_id: number; thread_id: number | null }>;
  if (removed.length === 0) throw new AppError('not_found', 'Привязка не найдена');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.binding_removed',
    objectType: 'tg_chat_binding',
    objectId: bindingId,
    tournamentId,
    before: removed[0] ?? null,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

// ---------------------------------------------------------------------
// /teamlist с сайта: статус, обновить, удалить, автообновление (5B, 6.3)
// ---------------------------------------------------------------------

export type TeamlistState = {
  autoupdate: boolean;
  bindings: Array<PanelBinding & { publishedMessageId: number | null; publishedAt: string | null }>;
};

async function teamlistBindings(groupId: string): Promise<Array<BindingRow & { published: { message_id: number; updated_at: string } | null }>> {
  const rows = unwrap(
    await getDb().from('tg_chat_bindings').select(COLUMNS).eq('group_id', groupId).eq('purpose', 'teamlist').limit(20),
    'teamlist.bindings',
  ) as unknown as BindingRow[];
  if (rows.length === 0) return [];
  const published = unwrap(
    await getDb()
      .from('tg_published_messages')
      .select('binding_id, message_id, updated_at')
      .eq('kind', 'teamlist')
      .eq('object_id', groupId)
      .is('deleted_at', null),
    'teamlist.published',
  ) as Array<{ binding_id: string | null; message_id: number; updated_at: string }>;
  return rows.map((r) => ({ ...r, published: published.find((p) => p.binding_id === r.id) ?? null }));
}

export async function getTeamlistState(user: SessionUser, tournamentId: string, groupId: string): Promise<TeamlistState> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  await loadGroupInTournament(tournamentId, groupId);
  const group = unwrapMaybe(await getDb().from('groups').select('teamlist_autoupdate').eq('id', groupId).maybeSingle(), 'teamlist.group') as {
    teamlist_autoupdate: boolean;
  } | null;
  const rows = await teamlistBindings(groupId);
  return {
    autoupdate: group?.teamlist_autoupdate ?? true,
    bindings: rows.map((r) => ({ ...toPanel(r), publishedMessageId: r.published?.message_id ?? null, publishedAt: r.published?.updated_at ?? null })),
  };
}

export async function publishTeamlist(user: SessionUser, tournamentId: string, groupId: string, meta: RequestMeta): Promise<number> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  await loadGroupInTournament(tournamentId, groupId);
  const bindings = (await teamlistBindings(groupId)).filter((b) => b.is_active);
  if (bindings.length === 0) throw new AppError('validation', 'Нет привязанной темы: отправьте /teamlist в нужной теме чата и выберите эту группу');
  for (const b of bindings) {
    await enqueueBotJob({
      kind: 'teamlist_publish',
      payload: { group_id: groupId, binding_id: b.id },
      priority: PRIORITY.normal,
      chatId: b.chat_id,
      tournamentId,
      dedupeKey: `teamlist:${groupId}:${b.id}`,
      createdBy: user.id,
    });
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.teamlist_publish',
    objectType: 'group',
    objectId: groupId,
    tournamentId,
    after: { chats: bindings.length },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return bindings.length;
}

export async function deleteTeamlist(user: SessionUser, tournamentId: string, groupId: string, meta: RequestMeta): Promise<number> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  await loadGroupInTournament(tournamentId, groupId);
  const bindings = (await teamlistBindings(groupId)).filter((b) => b.published);
  for (const b of bindings) {
    await enqueueBotJob({
      kind: 'teamlist_delete',
      payload: { group_id: groupId, binding_id: b.id },
      priority: PRIORITY.normal,
      chatId: b.chat_id,
      tournamentId,
      createdBy: user.id,
    });
  }
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'telegram.teamlist_delete', objectType: 'group', objectId: groupId, tournamentId, ip: meta.ip, userAgent: meta.userAgent });
  return bindings.length;
}

export async function setTeamlistAutoupdate(user: SessionUser, tournamentId: string, groupId: string, on: boolean, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  await loadGroupInTournament(tournamentId, groupId);
  unwrap(await getDb().from('groups').update({ teamlist_autoupdate: on }).eq('id', groupId).eq('tournament_id', tournamentId), 'teamlist.autoupdate');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.teamlist_autoupdate',
    objectType: 'group',
    objectId: groupId,
    tournamentId,
    after: { autoupdate: on },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

/**
 * Слоты изменились → если список опубликован и автообновление включено, бот правит
 * то же сообщение (фоновая задача со склейкой: серия правок даст одно обновление).
 * Сбой здесь не ломает действие пользователя.
 */
export async function notifyTeamlistChanged(groupIds: readonly string[]): Promise<void> {
  const ids = [...new Set(groupIds)].slice(0, 50);
  if (ids.length === 0) return;
  try {
    const groups = unwrap(
      await getDb().from('groups').select('id, tournament_id, teamlist_autoupdate').in('id', ids).eq('teamlist_autoupdate', true),
      'teamlist.auto_groups',
    ) as Array<{ id: string; tournament_id: string }>;
    for (const g of groups) {
      const bindings = (await teamlistBindings(g.id)).filter((b) => b.is_active && b.published);
      if (bindings.length === 0 || !(await ownerSubscriptionActive(g.tournament_id))) continue;
      for (const b of bindings) {
        await enqueueBotJob({
          kind: 'teamlist_publish',
          payload: { group_id: g.id, binding_id: b.id },
          priority: PRIORITY.background,
          chatId: b.chat_id,
          tournamentId: g.tournament_id,
          dedupeKey: `teamlist:${g.id}:${b.id}`,
          createdBy: null,
        });
      }
    }
  } catch (error) {
    logger.error('teamlist.autoupdate_failed', { error });
  }
}

/** Группы, где команда стоит в слоте (для автообновления после правки карточки команды). */
export async function groupsOfTeam(teamId: string): Promise<string[]> {
  // Как и автообновление, не должен ломать сохранение карточки команды
  const { data, error } = await getDb().from('group_slots').select('group_id').eq('team_id', teamId).limit(200);
  if (error) {
    logger.error('teamlist.team_groups_failed', { code: error.code });
    return [];
  }
  return (data as Array<{ group_id: string }>).map((r) => r.group_id);
}

/** Последние задачи бота по турниру — организатор видит, что отправлено и что застряло. */
export type TournamentJob = { id: number; kind: string; status: string; createdAt: string; sentAt: string | null; lastError: string | null; attempts: number };

export async function listTournamentJobs(user: SessionUser, tournamentId: string): Promise<TournamentJob[]> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const rows = unwrap(
    await getDb()
      .from('bot_outbox')
      .select('id, kind, status, created_at, sent_at, last_error, attempts')
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: false })
      .limit(25),
    'outbox.tournament_jobs',
  ) as Array<{ id: number; kind: string; status: string; created_at: string; sent_at: string | null; last_error: string | null; attempts: number }>;
  return rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, createdAt: r.created_at, sentAt: r.sent_at, lastError: r.last_error, attempts: r.attempts }));
}

/**
 * Массовая смена темы (B, P1): выбранные группы получают привязку «список команд» или «ID и пароль»
 * в теме, куда бот уже добавлен (берётся из любой активной привязки турнира). Прежние привязки
 * групп с той же целью выключаются; уже опубликованные сообщения остаются в старой теме.
 */
export async function moveGroupsToThread(
  user: SessionUser,
  tournamentId: string,
  input: { targetBindingId: string; purpose: 'teamlist' | 'lobby'; groupIds: string[] },
  meta: RequestMeta,
): Promise<number> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  const target = unwrapMaybe(
    await getDb().from('tg_chat_bindings').select('chat_id, thread_id, chat_title').eq('id', input.targetBindingId).eq('tournament_id', tournamentId).eq('is_active', true).maybeSingle(),
    'bindings.move_target',
  ) as { chat_id: number; thread_id: number | null; chat_title: string | null } | null;
  if (!target) throw new AppError('not_found', 'Тема не найдена или бот потерял к ней доступ');
  const groups = unwrap(await getDb().from('groups').select('id, name').eq('tournament_id', tournamentId).in('id', input.groupIds), 'bindings.move_groups') as Array<{ id: string; name: string }>;
  if (groups.length === 0) throw new AppError('validation', 'Выберите группы');
  for (const g of groups) {
    const id = unwrap(
      await getDb().rpc('upsert_chat_binding', {
        p_chat_id: target.chat_id,
        p_thread_id: target.thread_id,
        p_purpose: input.purpose,
        p_tournament_id: tournamentId,
        p_group_id: g.id,
        p_label: null,
        p_chat_title: target.chat_title,
        p_user_id: user.id,
        p_telegram_id: null,
      }),
      'bindings.move_upsert',
    ) as string;
    unwrap(
      await getDb()
        .from('tg_chat_bindings')
        .update({ is_active: false, inactive_reason: 'Группа перенесена в другую тему' })
        .eq('tournament_id', tournamentId)
        .eq('group_id', g.id)
        .eq('purpose', input.purpose)
        .eq('is_active', true)
        .neq('id', id),
      'bindings.move_old',
    );
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.groups_moved',
    objectType: 'tournament',
    objectId: tournamentId,
    tournamentId,
    after: { purpose: input.purpose, groups: groups.map((g) => g.name), chat: target.chat_title, thread: target.thread_id },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return groups.length;
}
