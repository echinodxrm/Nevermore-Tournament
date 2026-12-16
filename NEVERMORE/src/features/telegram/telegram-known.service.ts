import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { isChatAdmin } from '@/lib/telegram-membership.server';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { enqueueBotJob, PRIORITY } from '@/features/telegram/telegram-outbox.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Выбор чата и темы из списка вместо команд в Telegram. Бот запоминает чаты, где он
 * администратор, и темы, которые видел (Bot API не отдаёт список тем). Организатору видны
 * только чаты, где он сам администратор (проверка getChatMember по его привязанному Telegram).
 */
export type ConnectableTopic = { value: string; chatId: number; threadId: number | null; label: string };
export type ConnectableChats = { linked: boolean; topics: ConnectableTopic[] };

async function linkedTelegramId(userId: string): Promise<number | null> {
  const rows = unwrap(await getDb().from('tg_organizers').select('telegram_user_id').eq('user_id', userId).limit(1), 'known.linked') as Array<{ telegram_user_id: number }>;
  return rows[0] ? Number(rows[0].telegram_user_id) : null;
}

export async function listConnectableTopics(user: SessionUser): Promise<ConnectableChats> {
  const tg = await linkedTelegramId(user.id);
  if (!tg) return { linked: false, topics: [] };
  const chats = unwrap(
    await getDb().from('tg_known_chats').select('chat_id, title, is_forum, tg_known_topics(thread_id, name, closed)').eq('bot_status', 'administrator').order('updated_at', { ascending: false }).limit(40),
    'known.chats',
  ) as unknown as Array<{ chat_id: number; title: string | null; is_forum: boolean; tg_known_topics: Array<{ thread_id: number; name: string; closed: boolean }> | null }>;
  const topics: ConnectableTopic[] = [];
  for (const c of chats) {
    const chatId = Number(c.chat_id);
    if (user.role !== 'owner' && !(await isChatAdmin(chatId, tg))) continue;
    const title = c.title ?? 'Чат';
    topics.push({ value: `${chatId}:0`, chatId, threadId: null, label: c.is_forum ? `${title} · General` : title });
    for (const t of (c.tg_known_topics ?? []).filter((x) => !x.closed).sort((a, b) => a.name.localeCompare(b.name, 'ru'))) {
      topics.push({ value: `${chatId}:${t.thread_id}`, chatId, threadId: Number(t.thread_id), label: `${title} · ${t.name}` });
    }
  }
  return { linked: true, topics };
}

export async function connectTopic(
  user: SessionUser,
  tournamentId: string,
  input: { topic: string; purpose: 'teamlist' | 'lobby' | 'results'; groupId: string | null },
  meta: RequestMeta,
): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  const allowed = await listConnectableTopics(user);
  const topic = allowed.topics.find((t) => t.value === input.topic);
  if (!topic) throw new AppError('forbidden', 'Этот чат недоступен: бот должен быть администратором, а вы — администратором чата');
  if (input.purpose !== 'results' && !input.groupId) throw new AppError('validation', 'Выберите группу');
  if (input.groupId) {
    const g = unwrap(await getDb().from('groups').select('id').eq('id', input.groupId).eq('tournament_id', tournamentId).maybeSingle(), 'known.group');
    if (!g) throw new AppError('not_found', 'Группа не найдена');
  }
  const chat = unwrap(await getDb().from('tg_known_chats').select('title').eq('chat_id', topic.chatId).single(), 'known.chat_title') as { title: string | null };
  const bindingId = unwrap(
    await getDb().rpc('upsert_chat_binding', {
      p_chat_id: topic.chatId,
      p_thread_id: topic.threadId,
      p_purpose: input.purpose,
      p_tournament_id: tournamentId,
      p_group_id: input.purpose === 'results' ? null : input.groupId,
      p_label: topic.label.slice(0, 120),
      p_chat_title: chat.title,
      p_user_id: user.id,
      p_telegram_id: null,
    }),
    'known.bind',
  ) as string;
  if (input.purpose === 'teamlist' && input.groupId) {
    await enqueueBotJob({
      kind: 'teamlist_publish',
      payload: { group_id: input.groupId, binding_id: bindingId },
      priority: PRIORITY.normal,
      chatId: topic.chatId,
      tournamentId,
      dedupeKey: `teamlist:${input.groupId}:${bindingId}`,
      createdBy: user.id,
    });
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.binding_connected',
    objectType: 'tg_binding',
    objectId: bindingId,
    tournamentId,
    after: { purpose: input.purpose, group_id: input.groupId, thread_id: topic.threadId },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function setTeamlistFields(user: SessionUser, tournamentId: string, fields: 'name' | 'name_tag' | 'name_tag_captain', meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  unwrap(await getDb().from('tournaments').update({ teamlist_fields: fields }).eq('id', tournamentId), 'teamlist.fields');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'telegram.teamlist_fields', objectType: 'tournament', objectId: tournamentId, tournamentId, after: { fields }, ip: meta.ip, userAgent: meta.userAgent });
}

export async function getTeamlistFields(tournamentId: string): Promise<'name' | 'name_tag' | 'name_tag_captain'> {
  const row = unwrap(await getDb().from('tournaments').select('teamlist_fields').eq('id', tournamentId).single(), 'teamlist.fields_get') as { teamlist_fields: 'name' | 'name_tag' | 'name_tag_captain' };
  return row.teamlist_fields;
}
