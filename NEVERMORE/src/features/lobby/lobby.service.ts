import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { canInTournament } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadGroupInTournament } from '@/features/stages/stages.service';
import { enqueueBotJob, PRIORITY } from '@/features/telegram/telegram-outbox.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * ID и пароль лобби (6.4). Пароль виден только тем, у кого есть право lobby.edit в турнире,
 * в публичный слой и в логи не попадает (ключ room_password вырезается логгером и аудитом).
 */
export type MatchLobby = {
  matchId: string;
  roomId: string | null;
  /** null — пароля нет или у пользователя нет права его видеть */
  password: string | null;
  hasPassword: boolean;
  autoDeleteMinutes: number | null;
  publishedAt: string | null;
  updatedAt: string | null;
};

export type LobbyBoard = { canEdit: boolean; lobbies: Record<string, MatchLobby>; hasBinding: boolean };

export async function getGroupLobbies(user: SessionUser, tournamentId: string, groupId: string): Promise<LobbyBoard> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.view');
  await loadGroupInTournament(tournamentId, groupId);
  const canEdit = canInTournament(toActor(user), 'lobby.edit', access.context);
  const db = getDb();
  const matches = unwrap(await db.from('matches').select('id').eq('group_id', groupId), 'lobby.matches') as Array<{ id: string }>;
  const rows = matches.length
    ? (unwrap(
        await db
          .from('lobby_credentials')
          .select('match_id, room_id, room_password, auto_delete_minutes, published_at, updated_at')
          .in('match_id', matches.map((m) => m.id)),
        'lobby.list',
      ) as Array<{ match_id: string; room_id: string; room_password: string | null; auto_delete_minutes: number | null; published_at: string | null; updated_at: string }>)
    : [];
  const bindings = unwrap(
    await db.from('tg_chat_bindings').select('id, group_id').eq('tournament_id', tournamentId).eq('purpose', 'lobby').eq('is_active', true).limit(20),
    'lobby.bindings',
  ) as Array<{ id: string; group_id: string | null }>;
  const lobbies: Record<string, MatchLobby> = {};
  for (const r of rows) {
    lobbies[r.match_id] = {
      matchId: r.match_id,
      roomId: canEdit ? r.room_id : null,
      password: canEdit ? r.room_password : null,
      hasPassword: r.room_password !== null,
      autoDeleteMinutes: r.auto_delete_minutes,
      publishedAt: r.published_at,
      updatedAt: r.updated_at,
    };
  }
  return { canEdit, lobbies, hasBinding: bindings.some((b) => b.group_id === groupId || b.group_id === null) };
}

/** Тема для отправки: привязанная к группе важнее привязанной ко всему турниру. */
async function lobbyBinding(tournamentId: string, groupId: string): Promise<{ id: string; chat_id: number } | null> {
  const rows = unwrap(
    await getDb()
      .from('tg_chat_bindings')
      .select('id, chat_id, group_id, created_at')
      .eq('tournament_id', tournamentId)
      .eq('purpose', 'lobby')
      .eq('is_active', true)
      .or(`group_id.eq.${groupId},group_id.is.null`)
      .order('created_at', { ascending: false })
      .limit(10),
    'lobby.binding',
  ) as Array<{ id: string; chat_id: number; group_id: string | null }>;
  return rows.find((r) => r.group_id === groupId) ?? rows.find((r) => r.group_id === null) ?? null;
}

export type LobbyInput = { matchId: string; roomId: string; password: string | null; autoDeleteMinutes: number | null; publish: boolean; dmCaptains: boolean };

export async function saveLobby(user: SessionUser, tournamentId: string, groupId: string, input: LobbyInput, meta: RequestMeta): Promise<{ published: boolean; dmCaptains: number }> {
  await requireTournamentAccess(user, tournamentId, 'lobby.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const match = unwrapMaybe(
    await getDb().from('matches').select('id, game_number, starts_at').eq('id', input.matchId).eq('group_id', groupId).maybeSingle(),
    'lobby.match',
  ) as { id: string; game_number: number; starts_at: string | null } | null;
  if (!match) throw new AppError('not_found', 'Игра не найдена');
  const binding = input.publish ? await lobbyBinding(tournamentId, groupId) : null;
  if (input.publish && !binding) {
    throw new AppError('validation', 'Нет темы для ID и паролей: отправьте /id в нужной теме чата турнира и выберите группу');
  }
  unwrap(
    await getDb()
      .from('lobby_credentials')
      .upsert(
        {
          match_id: match.id,
          tournament_id: tournamentId,
          room_id: input.roomId,
          room_password: input.password,
          auto_delete_minutes: input.autoDeleteMinutes,
          updated_by: user.id,
          updated_at: new Date().toISOString(),
          // Новые данные ещё не в чате: отметку поставит бот после отправки
          published_at: null,
        },
        { onConflict: 'match_id' },
      ),
    'lobby.save',
  );
  if (binding) {
    await enqueueBotJob({
      kind: 'lobby_publish',
      payload: { match_id: match.id, binding_id: binding.id },
      priority: PRIORITY.critical,
      chatId: binding.chat_id,
      tournamentId,
      // ID лобби теряет смысл после матча (6.13 г)
      expiresAt: match.starts_at ? new Date(new Date(match.starts_at).getTime() + 3 * 3600_000).toISOString() : null,
      createdBy: user.id,
    });
    if (input.autoDeleteMinutes && match.starts_at) {
      await enqueueBotJob({
        kind: 'lobby_delete',
        payload: { match_id: match.id, binding_id: binding.id },
        priority: PRIORITY.background,
        chatId: binding.chat_id,
        tournamentId,
        dedupeKey: `lobby_delete:${match.id}:${binding.id}`,
        runAfter: new Date(new Date(match.starts_at).getTime() + input.autoDeleteMinutes * 60_000).toISOString(),
        createdBy: user.id,
      });
    }
  }
  // Капитанам команд группы — в личку за 15 минут до старта (или сразу, если позже)
  let dmCaptains = 0;
  if (input.dmCaptains) {
    const slots = unwrap(await getDb().from('group_slots').select('team_id').eq('group_id', groupId).not('team_id', 'is', null), 'lobby.dm_slots') as Array<{ team_id: string }>;
    const captains = slots.length
      ? (unwrap(
          await getDb().from('team_captains').select('telegram_user_id').in('team_id', slots.map((x) => x.team_id)).not('telegram_user_id', 'is', null),
          'lobby.dm_captains',
        ) as Array<{ telegram_user_id: number }>)
      : [];
    const startMs = match.starts_at ? new Date(match.starts_at).getTime() : Date.now();
    const runAfter = new Date(Math.max(Date.now(), startMs - 15 * 60_000)).toISOString();
    for (const tg of [...new Set(captains.map((c) => Number(c.telegram_user_id)))]) {
      await enqueueBotJob({
        kind: 'lobby_dm',
        payload: { match_id: match.id, chat_id: tg },
        priority: PRIORITY.critical,
        chatId: tg,
        recipient: tg,
        tournamentId,
        dedupeKey: `lobby_dm:${match.id}:${tg}`,
        runAfter,
        expiresAt: new Date(startMs + 3 * 3600_000).toISOString(),
        createdBy: user.id,
      });
      dmCaptains += 1;
    }
  }
  // В аудит — только факт и Room ID, без пароля
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: binding ? 'lobby.credentials_published' : 'lobby.credentials_set',
    objectType: 'match',
    objectId: match.id,
    tournamentId,
    after: { game: match.game_number, room_id: input.roomId, has_password: input.password !== null, auto_delete_minutes: input.autoDeleteMinutes, dm_captains: dmCaptains },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { published: binding !== null, dmCaptains };
}

export async function clearLobby(user: SessionUser, tournamentId: string, groupId: string, matchId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'lobby.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const match = unwrapMaybe(await getDb().from('matches').select('id').eq('id', matchId).eq('group_id', groupId).maybeSingle(), 'lobby.match') as { id: string } | null;
  if (!match) throw new AppError('not_found', 'Игра не найдена');
  const published = unwrap(
    await getDb().from('tg_published_messages').select('binding_id, chat_id').eq('kind', 'lobby').eq('object_id', matchId).is('deleted_at', null),
    'lobby.published',
  ) as Array<{ binding_id: string | null; chat_id: number }>;
  for (const p of published) {
    if (!p.binding_id) continue;
    await enqueueBotJob({ kind: 'lobby_delete', payload: { match_id: matchId, binding_id: p.binding_id }, priority: PRIORITY.critical, chatId: p.chat_id, tournamentId, createdBy: user.id });
  }
  unwrap(await getDb().from('lobby_credentials').delete().eq('match_id', matchId), 'lobby.clear');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'lobby.credentials_cleared', objectType: 'match', objectId: matchId, tournamentId, ip: meta.ip, userAgent: meta.userAgent });
}
