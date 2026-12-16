import type { SupabaseClient } from '@supabase/supabase-js';
import { must } from '../lib/database.client.ts';
import { logger } from '../lib/app-logger.logger.ts';
import type { TeamlistInput } from '../render/teamlist.renderer.ts';
import type { LobbyInput } from '../render/lobby.renderer.ts';
import type { RewardView } from '../render/advent.renderer.ts';
import type { InviteView } from '../registration/registration.renderer.ts';

/** Чтение и запись данных бота. Только service_role; секреты (пароль лобби) не логируются. */
export type Binding = {
  id: string;
  chat_id: number;
  thread_id: number | null;
  purpose: 'teamlist' | 'lobby' | 'proof' | 'results' | 'banner' | 'general';
  tournament_id: string;
  group_id: string | null;
  is_active: boolean;
  label: string | null;
};

export type ProofChannel = { chat_id: number; title: string };
export type ProofSettings = {
  bindingId: string;
  tournamentId: string;
  chatId: number;
  threadId: number | null;
  channels: ProofChannel[];
  min: number;
  max: number;
  recheckMinutes: number;
  /** Группа, куда засчитанная заявка сразу вписывает команду (null — без авторегистрации) */
  autoregGroupId: string | null;
};
export type ProofEvaluation = {
  ok: boolean;
  error?: string;
  attempt_id?: string;
  roster_id?: string | null;
  status?: 'accepted' | 'rejected' | 'pending';
  valid?: number;
  total?: number;
  min?: number;
  players?: Array<{ username: string | null; telegram_user_id: number | null; status: 'ok' | 'not_subscribed' | 'duplicate' | 'unknown_id' | 'check_failed' | 'banned'; missing: string[] }>;
};
export type StoredAttempt = {
  id: string;
  tournament_id: string;
  binding_id: string | null;
  chat_id: number | null;
  thread_id: number | null;
  message_id: number | null;
  submitted_by: number;
  team_name: string;
  team_key: string;
  team_id: string | null;
  team_match: string;
  players: Array<{ username: string | null; label?: string; telegram_user_id: number | null }>;
  min_required: number;
  team_tag: string | null;
  captain_username: string | null;
};
export type PaymentChat = { userId: string; tournamentId: string | null; stageId: string | null };
export type SheetSource = {
  title: string;
  stages: Array<{ id: string; name: string }>;
  payments: Array<{
    stage_id: string | null;
    team_name: string;
    amount: number;
    currency: string;
    payer: string | null;
    note: string | null;
    paid_at: string;
    receipt_token: string;
    receipt_path: string | null;
    group_name: string | null;
  }>;
};
export type RosterForRecheck = {
  id: string;
  tournamentId: string;
  teamKey: string;
  teamName: string;
  teamId: string | null;
  teamMatch: string;
  captainId: number;
  min: number;
  members: Array<{ telegramUserId: number; username: string | null }>;
};

const ROSTER_COLUMNS = 'id, tournament_id, team_key, team_name, team_id, team_match, captain_telegram_id, proof_attempts(min_required), roster_members(telegram_user_id, username)';

function parseProofSettings(s: { channels: unknown; min_valid_players: number; max_players: number; recheck_minutes: number; autoreg_group_id?: string | null }) {
  const channels = Array.isArray(s.channels)
    ? (s.channels as Array<Record<string, unknown>>).filter((c) => typeof c.chat_id === 'number').map((c) => ({ chat_id: Number(c.chat_id), title: String(c.title ?? c.chat_id) }))
    : [];
  return { channels, min: s.min_valid_players, max: s.max_players, recheckMinutes: s.recheck_minutes, autoregGroupId: s.autoreg_group_id ?? null };
}

const USERNAME = /^[A-Za-z0-9_]{4,32}$/;

export type RegWelcomeData = {
  teamName: string;
  teamTag: string;
  slot: number;
  groupId: string;
  groupName: string;
  startsAt: string | null;
  stageName: string;
  tournamentTitle: string;
  tournamentSlug: string | null;
  captainChatUrl: string | null;
  organizerUrl: string | null;
};

export class BotData {
  private readonly db: SupabaseClient;
  private readonly subscriptionCache = new Map<string, { active: boolean; at: number }>();

  constructor(db: SupabaseClient) {
    this.db = db;
  }

  async touchTgUser(user: { id: number; username?: string; first_name?: string }, startedBot = false): Promise<void> {
    const row: Record<string, unknown> = {
      telegram_user_id: user.id,
      last_username: user.username && USERNAME.test(user.username) ? user.username : null,
      first_name: user.first_name?.slice(0, 64) ?? null,
      last_seen_at: new Date().toISOString(),
    };
    if (startedBot) {
      row.started_bot = true;
      row.blocked_bot = false;
    }
    must(await this.db.from('tg_users').upsert(row, { onConflict: 'telegram_user_id' }), 'tg_users.upsert');
  }

  /** Кнопка «Не присылать рассылки»: настройка из профиля Mini App (player_profiles.notifications_enabled). */
  async setBroadcastsEnabled(telegramUserId: number, enabled: boolean): Promise<void> {
    must(await this.db.from('player_profiles').upsert({ telegram_user_id: telegramUserId, notifications_enabled: enabled }, { onConflict: 'telegram_user_id' }), 'profile.notifications');
  }

  async markBlocked(telegramUserId: number): Promise<void> {
    must(await this.db.from('tg_users').update({ blocked_bot: true }).eq('telegram_user_id', telegramUserId), 'tg_users.blocked');
  }

  async requeueNeedsStart(telegramUserId: number): Promise<number> {
    return must(await this.db.rpc('requeue_needs_start', { p_telegram_user_id: telegramUserId }), 'requeue') as number;
  }

  async consumeLinkCode(codeHash: string, telegramUserId: number, username: string | null): Promise<{ ok: boolean; error?: string; role?: string }> {
    return must(
      await this.db.rpc('consume_link_code', { p_code_hash: codeHash, p_telegram_user_id: telegramUserId, p_username: username }),
      'link.consume',
    ) as { ok: boolean; error?: string; role?: string };
  }

  async unlink(telegramUserId: number): Promise<string | null> {
    const rows = must(
      await this.db.from('tg_organizers').delete().eq('telegram_user_id', telegramUserId).select('user_id'),
      'link.unlink',
    ) as Array<{ user_id: string }>;
    const userId = rows[0]?.user_id ?? null;
    if (userId) await this.audit({ actorUserId: userId, telegramId: telegramUserId, action: 'telegram.unlink', objectType: 'app_user', objectId: userId });
    return userId;
  }

  async access(telegramUserId: number, tournamentId: string, action: string): Promise<{ ok: boolean; error?: string; user_id?: string; subscription_active?: boolean }> {
    return must(
      await this.db.rpc('bot_actor_access', { p_telegram_user_id: telegramUserId, p_tournament_id: tournamentId, p_action: action }),
      'access',
    ) as { ok: boolean; error?: string; user_id?: string; subscription_active?: boolean };
  }

  async listTournaments(telegramUserId: number, action: string): Promise<Array<{ id: string; title: string }>> {
    return must(
      await this.db.rpc('bot_list_tournaments', { p_telegram_user_id: telegramUserId, p_action: action, p_limit: 8 }),
      'access.list',
    ) as Array<{ id: string; title: string }>;
  }

  async isLinked(telegramUserId: number): Promise<boolean> {
    const rows = must(await this.db.from('tg_organizers').select('user_id').eq('telegram_user_id', telegramUserId).limit(1), 'link.check') as unknown[];
    return rows.length > 0;
  }

  async listGroups(tournamentId: string): Promise<Array<{ id: string; name: string; stageName: string; startsAt: string | null }>> {
    const rows = must(
      await this.db
        .from('groups')
        .select('id, name, position, starts_at, stages!inner(name, position, status)')
        .eq('tournament_id', tournamentId)
        .neq('stages.status', 'finished')
        .limit(60),
      'groups.list',
    ) as unknown as Array<{ id: string; name: string; position: number; starts_at: string | null; stages: { name: string; position: number } | null }>;
    return rows
      .sort((a, b) => (a.stages?.position ?? 0) - (b.stages?.position ?? 0) || a.position - b.position)
      .map((g) => ({ id: g.id, name: g.name, stageName: g.stages?.name ?? '', startsAt: g.starts_at }));
  }

  async groupTournament(groupId: string): Promise<{ id: string; name: string; tournament_id: string } | null> {
    return must(await this.db.from('groups').select('id, name, tournament_id').eq('id', groupId).maybeSingle(), 'groups.get') as {
      id: string;
      name: string;
      tournament_id: string;
    } | null;
  }

  async tournamentTitle(tournamentId: string): Promise<string | null> {
    const row = must(await this.db.from('tournaments').select('title').eq('id', tournamentId).maybeSingle(), 'tournaments.title') as { title: string } | null;
    return row?.title ?? null;
  }

  /** SEC-5: подписка владельца турнира, кэш 60 с (проверка перед каждой задачей). */
  async ownerSubscriptionActive(tournamentId: string): Promise<boolean> {
    const cached = this.subscriptionCache.get(tournamentId);
    if (cached && Date.now() - cached.at < 60_000) return cached.active;
    const t = must(await this.db.from('tournaments').select('owner_id').eq('id', tournamentId).maybeSingle(), 'tournaments.owner') as { owner_id: string } | null;
    const active = t ? (must(await this.db.rpc('is_subscription_active', { p_user_id: t.owner_id }), 'subscription') as boolean) : false;
    this.subscriptionCache.set(tournamentId, { active, at: Date.now() });
    return active;
  }

  async upsertBinding(input: {
    chatId: number;
    threadId: number | null;
    purpose: Binding['purpose'];
    tournamentId: string;
    groupId: string | null;
    label: string | null;
    chatTitle: string | null;
    userId: string | null;
    telegramId: number;
  }): Promise<string> {
    const id = must(
      await this.db.rpc('upsert_chat_binding', {
        p_chat_id: input.chatId,
        p_thread_id: input.threadId,
        p_purpose: input.purpose,
        p_tournament_id: input.tournamentId,
        p_group_id: input.groupId,
        p_label: input.label,
        p_chat_title: input.chatTitle,
        p_user_id: input.userId,
        p_telegram_id: input.telegramId,
      }),
      'bindings.upsert',
    ) as string;
    await this.audit({
      actorUserId: input.userId,
      telegramId: input.telegramId,
      action: 'telegram.binding_created',
      objectType: 'tg_chat_binding',
      objectId: id,
      tournamentId: input.tournamentId,
      after: { purpose: input.purpose, chat_id: input.chatId, thread_id: input.threadId, group_id: input.groupId },
    });
    return id;
  }

  async getBinding(id: string): Promise<Binding | null> {
    return must(
      await this.db.from('tg_chat_bindings').select('id, chat_id, thread_id, purpose, tournament_id, group_id, is_active, label').eq('id', id).maybeSingle(),
      'bindings.get',
    ) as Binding | null;
  }

  async bindingsForThread(chatId: number, threadId: number | null): Promise<Array<Binding & { tournaments: { title: string } | null; groups: { name: string } | null }>> {
    let q = this.db
      .from('tg_chat_bindings')
      .select('id, chat_id, thread_id, purpose, tournament_id, group_id, is_active, label, tournaments(title), groups(name)')
      .eq('chat_id', chatId)
      .eq('is_active', true)
      .limit(30);
    q = threadId === null ? q.is('thread_id', null) : q.eq('thread_id', threadId);
    return must(await q, 'bindings.thread') as unknown as Array<Binding & { tournaments: { title: string } | null; groups: { name: string } | null }>;
  }

  async deactivateBinding(id: string, reason: string): Promise<void> {
    must(await this.db.from('tg_chat_bindings').update({ is_active: false, inactive_reason: reason.slice(0, 200) }).eq('id', id), 'bindings.deactivate');
  }

  async deactivateChat(chatId: number, reason: string): Promise<void> {
    must(await this.db.from('tg_chat_bindings').update({ is_active: false, inactive_reason: reason.slice(0, 200) }).eq('chat_id', chatId), 'bindings.chat_off');
  }

  async migrateChat(oldId: number, newId: number): Promise<void> {
    must(await this.db.rpc('migrate_telegram_chat', { p_old_chat_id: oldId, p_new_chat_id: newId }), 'chat.migrate');
  }

  async published(kind: 'teamlist' | 'lobby', objectId: string, chatId: number, threadId: number | null): Promise<{ id: string; message_id: number } | null> {
    let q = this.db.from('tg_published_messages').select('id, message_id').eq('kind', kind).eq('object_id', objectId).eq('chat_id', chatId).is('deleted_at', null);
    q = threadId === null ? q.is('thread_id', null) : q.eq('thread_id', threadId);
    return must(await q.maybeSingle(), 'published.get') as { id: string; message_id: number } | null;
  }

  async savePublished(input: { kind: 'teamlist' | 'lobby'; objectId: string; binding: Binding; messageId: number; replaceId: string | null }): Promise<void> {
    if (input.replaceId) {
      must(await this.db.from('tg_published_messages').update({ deleted_at: new Date().toISOString() }).eq('id', input.replaceId), 'published.replace');
    }
    must(
      await this.db.from('tg_published_messages').insert({
        kind: input.kind,
        object_id: input.objectId,
        binding_id: input.binding.id,
        tournament_id: input.binding.tournament_id,
        chat_id: input.binding.chat_id,
        thread_id: input.binding.thread_id,
        message_id: input.messageId,
      }),
      'published.insert',
    );
  }

  async touchPublished(id: string): Promise<void> {
    must(await this.db.from('tg_published_messages').update({ updated_at: new Date().toISOString() }).eq('id', id), 'published.touch');
  }

  async markPublishedDeleted(id: string): Promise<void> {
    must(await this.db.from('tg_published_messages').update({ deleted_at: new Date().toISOString() }).eq('id', id), 'published.delete');
  }

  async teamlistData(groupId: string): Promise<Omit<TeamlistInput, 'updatedAt'> | null> {
    const g = must(
      await this.db
        .from('groups')
        .select('id, name, capacity, starts_at, stages(name), tournaments(title, owner_id, teamlist_fields), group_slots(slot_number, confirmed_at, source, is_vip, team_id, teams(name, tag, team_captains(username, is_primary)))')
        .eq('id', groupId)
        .maybeSingle(),
      'teamlist.load',
    ) as unknown as {
      name: string;
      capacity: number;
      starts_at: string | null;
      stages: { name: string } | null;
      tournaments: { title: string; owner_id: string; teamlist_fields: 'name' | 'name_tag' | 'name_tag_captain' } | null;
      group_slots: Array<{
        slot_number: number;
        confirmed_at: string | null;
        source: string;
        is_vip: boolean;
        team_id: string | null;
        teams: { name: string; tag: string; team_captains: Array<{ username: string | null; is_primary: boolean }> | null } | null;
      }> | null;
    } | null;
    if (!g) return null;
    const templates = g.tournaments?.owner_id ? await this.templatesFor(g.tournaments.owner_id) : {};
    return {
      tournamentTitle: g.tournaments?.title ?? '',
      stageName: g.stages?.name ?? '',
      groupName: g.name,
      startsAt: g.starts_at,
      capacity: g.capacity,
      fields: g.tournaments?.teamlist_fields ?? 'name_tag_captain',
      templates: { teamlist: templates.teamlist, teamlist_row: templates.teamlist_row, teamlist_empty: templates.teamlist_empty },
      slots: (g.group_slots ?? []).map((s) => ({
        slotNumber: s.slot_number,
        confirmed: s.confirmed_at !== null,
        qualified: s.source === 'qualified',
        vip: s.is_vip,
        team: s.teams
          ? {
              name: s.teams.name,
              tag: s.teams.tag,
              captainUsername: (s.teams.team_captains ?? []).find((c) => c.is_primary)?.username ?? null,
            }
          : null,
      })),
    };
  }

  /** Данные сообщения лобби. Пароль возвращается только сюда и сразу уходит в рендер. */
  async lobbyData(matchId: string): Promise<LobbyInput | null> {
    const m = must(
      await this.db
        .from('matches')
        .select('id, game_number, starts_at, map_name, groups(name), stages(name), tournaments(title, owner_id)')
        .eq('id', matchId)
        .maybeSingle(),
      'lobby.match',
    ) as unknown as {
      game_number: number;
      starts_at: string | null;
      map_name: string | null;
      groups: { name: string } | null;
      stages: { name: string } | null;
      tournaments: { title: string; owner_id: string } | null;
    } | null;
    if (!m) return null;
    const c = must(
      await this.db.from('lobby_credentials').select('room_id, room_password, auto_delete_minutes').eq('match_id', matchId).maybeSingle(),
      'lobby.credentials',
    ) as { room_id: string; room_password: string | null; auto_delete_minutes: number | null } | null;
    if (!c) return null;
    return {
      tournamentTitle: m.tournaments?.title ?? '',
      stageName: m.stages?.name ?? '',
      groupName: m.groups?.name ?? '',
      gameNumber: m.game_number,
      mapName: m.map_name,
      startsAt: m.starts_at,
      roomId: c.room_id,
      password: c.room_password,
      autoDeleteMinutes: c.auto_delete_minutes,
      template: m.tournaments?.owner_id ? ((await this.templatesFor(m.tournaments.owner_id)).lobby ?? null) : null,
    };
  }

  async markLobbyPublished(matchId: string): Promise<void> {
    must(await this.db.from('lobby_credentials').update({ published_at: new Date().toISOString() }).eq('match_id', matchId), 'lobby.published');
  }

  /** Ближайшая несыгранная игра группы — для «/id ROOM PASS» в теме, привязанной к группе. */
  async nearestMatch(groupId: string): Promise<{ id: string; tournament_id: string; game_number: number; starts_at: string | null } | null> {
    const rows = must(
      await this.db
        .from('matches')
        .select('id, tournament_id, game_number, starts_at, status')
        .eq('group_id', groupId)
        .in('status', ['scheduled', 'live', 'postponed'])
        .order('game_number')
        .limit(1),
      'lobby.nearest',
    ) as Array<{ id: string; tournament_id: string; game_number: number; starts_at: string | null }>;
    return rows[0] ?? null;
  }

  async saveLobbyFromBot(input: { matchId: string; tournamentId: string; roomId: string; password: string | null; telegramId: number; userId: string | null; mapName: string | null }): Promise<void> {
    must(
      await this.db.from('lobby_credentials').upsert(
        {
          match_id: input.matchId,
          tournament_id: input.tournamentId,
          room_id: input.roomId,
          room_password: input.password,
          updated_by: input.userId,
          updated_by_telegram: input.telegramId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'match_id' },
      ),
      'lobby.save',
    );
    if (input.mapName) must(await this.db.from('matches').update({ map_name: input.mapName }).eq('id', input.matchId), 'lobby.map');
    await this.audit({
      actorUserId: input.userId,
      telegramId: input.telegramId,
      action: 'lobby.credentials_set',
      objectType: 'match',
      objectId: input.matchId,
      tournamentId: input.tournamentId,
      after: { room_id: input.roomId, via: 'bot' },
    });
  }

  async enqueue(params: {
    kind: string;
    payload: Record<string, unknown>;
    priority: number;
    chatId: number | null;
    tournamentId?: string | null;
    recipient?: number | null;
    dedupeKey?: string | null;
    jitter?: boolean;
    runAfter?: string | null;
    expiresAt?: string | null;
    maxAttempts: number;
    jitterMaxMs: number;
  }): Promise<number> {
    const res = must(
      await this.db.rpc('enqueue_outbox_job', {
        p_kind: params.kind,
        p_payload: params.payload,
        p_priority: params.priority,
        p_dedupe_key: params.dedupeKey ?? null,
        p_chat_id: params.chatId,
        p_tournament_id: params.tournamentId ?? null,
        p_recipient_telegram_id: params.recipient ?? null,
        p_run_after: params.runAfter ?? null,
        p_expires_at: params.expiresAt ?? null,
        p_jitter: params.jitter ?? false,
        p_max_jitter_ms: params.jitterMaxMs,
        p_max_attempts: params.maxAttempts,
      }),
      'outbox.enqueue',
    ) as { ok: boolean; job_id?: number; error?: string };
    if (!res.ok || typeof res.job_id !== 'number') throw new Error(`outbox.enqueue:${res.error ?? 'unknown'}`);
    return res.job_id;
  }

  // -------------------------------------------------------------------
  // Вход на сайт через бота и адвент
  // -------------------------------------------------------------------

  async confirmLogin(nonceHash: string, telegramUserId: number): Promise<string> {
    return must(await this.db.rpc('confirm_tg_login', { p_nonce_hash: nonceHash, p_telegram_user_id: telegramUserId }), 'login.confirm') as string;
  }

  async adventState(telegramUserId: number): Promise<unknown> {
    return must(await this.db.rpc('advent_state', { p_telegram_user_id: telegramUserId }), 'advent.state');
  }

  async adventOpen(telegramUserId: number, day: number, subscribed: boolean): Promise<Record<string, unknown>> {
    return must(
      await this.db.rpc('advent_open_day', { p_telegram_user_id: telegramUserId, p_day: day, p_channel: 'bot', p_subscribed: subscribed }),
      'advent.open',
    ) as Record<string, unknown>;
  }

  async adventNotify(telegramUserId: number, on: boolean): Promise<boolean> {
    return must(await this.db.rpc('advent_set_notify', { p_telegram_user_id: telegramUserId, p_notify: on }), 'advent.notify') as boolean;
  }

  async adventAnnounceDue(): Promise<number> {
    return must(await this.db.rpc('advent_announce_due', {}), 'advent.announce') as number;
  }

  /** Награда открытого дня: только владельцу открытия (chat_id личного чата = telegram id). */
  async adventReward(openId: string, telegramUserId: number): Promise<RewardView | null> {
    const row = must(
      await this.db
        .from('advent_opens')
        .select('day_number, telegram_user_id, season_id, points, tickets, promo_missing, badges(title, emoji), advent_promo_codes(code)')
        .eq('id', openId)
        .maybeSingle(),
      'advent.reward',
    ) as {
      day_number: number;
      telegram_user_id: number;
      season_id: string;
      points: number;
      tickets: number;
      promo_missing: boolean;
      badges: { title: string; emoji: string } | null;
      advent_promo_codes: { code: string } | null;
    } | null;
    if (!row || Number(row.telegram_user_id) !== telegramUserId) return null;
    const day = must(
      await this.db.from('advent_days').select('title, description').eq('season_id', row.season_id).eq('day_number', row.day_number).maybeSingle(),
      'advent.reward_day',
    ) as { title: string | null; description: string | null } | null;
    return {
      day: row.day_number,
      title: day?.title ?? null,
      description: day?.description ?? null,
      points: row.points,
      tickets: row.tickets,
      badge: row.badges,
      promoCode: row.advent_promo_codes?.code ?? null,
      promoMissing: row.promo_missing,
    };
  }

  /** Временная ссылка на готовую картинку (Telegram сам скачает её по HTTPS). */
  async renderUrl(path: string): Promise<string | null> {
    const { data, error } = await this.db.storage.from('private-media').createSignedUrl(path, 600);
    if (error || !data?.signedUrl) {
      logger.warn('render.signed_url_failed', { message: error?.message });
      return null;
    }
    return data.signedUrl;
  }

  async removeRender(path: string): Promise<void> {
    const { error } = await this.db.storage.from('private-media').remove([path]);
    if (error) logger.warn('render.remove_failed', { message: error.message });
  }

  // -------------------------------------------------------------------
  // /proof
  // -------------------------------------------------------------------

  async proofSettingsForThread(chatId: number, threadId: number | null): Promise<ProofSettings | null> {
    let q = this.db
      .from('tg_chat_bindings')
      .select('id, tournament_id, proof_settings(channels, min_valid_players, max_players, recheck_minutes, autoreg_group_id)')
      .eq('chat_id', chatId)
      .eq('purpose', 'proof')
      .eq('is_active', true);
    q = threadId ? q.eq('thread_id', threadId) : q.is('thread_id', null);
    const rows = must(await q.limit(1), 'proof.settings') as unknown as Array<{
      id: string;
      tournament_id: string;
      proof_settings: { channels: unknown; min_valid_players: number; max_players: number; recheck_minutes: number; autoreg_group_id: string | null } | null;
    }>;
    const row = rows[0];
    if (!row?.proof_settings) return null;
    return { bindingId: row.id, tournamentId: row.tournament_id, ...parseProofSettings(row.proof_settings), chatId, threadId };
  }

  async proofSettingsForBinding(bindingId: string): Promise<ProofSettings | null> {
    const row = must(
      await this.db
        .from('tg_chat_bindings')
        .select('id, chat_id, thread_id, tournament_id, is_active, proof_settings(channels, min_valid_players, max_players, recheck_minutes, autoreg_group_id)')
        .eq('id', bindingId)
        .maybeSingle(),
      'proof.settings_binding',
    ) as unknown as {
      id: string;
      chat_id: number;
      thread_id: number | null;
      tournament_id: string;
      is_active: boolean;
      proof_settings: { channels: unknown; min_valid_players: number; max_players: number; recheck_minutes: number; autoreg_group_id: string | null } | null;
    } | null;
    if (!row?.proof_settings || !row.is_active) return null;
    return { bindingId: row.id, tournamentId: row.tournament_id, chatId: Number(row.chat_id), threadId: row.thread_id, ...parseProofSettings(row.proof_settings) };
  }

  async saveProofSettings(input: { bindingId: string; tournamentId: string; channels: ProofChannel[]; min: number; max: number; recheckMinutes: number; telegramId: number }): Promise<void> {
    must(
      await this.db.from('proof_settings').upsert(
        {
          binding_id: input.bindingId,
          tournament_id: input.tournamentId,
          channels: input.channels,
          min_valid_players: input.min,
          max_players: input.max,
          recheck_minutes: input.recheckMinutes,
          updated_by_telegram: input.telegramId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'binding_id' },
      ),
      'proof.settings_save',
    );
  }

  /** ID по @username из реестра тех, кто запускал бота. */
  async idsByUsernames(usernames: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!usernames.length) return out;
    const rows = must(
      await this.db.from('tg_users').select('telegram_user_id, last_username').in('last_username', usernames).limit(50),
      'proof.ids',
    ) as Array<{ telegram_user_id: number; last_username: string }>;
    // Регистр в @username не важен: сравниваем без учёта регистра
    const wanted = new Map(usernames.map((u) => [u.toLowerCase(), u]));
    for (const r of rows) {
      const key = wanted.get(r.last_username.toLowerCase());
      if (key) out.set(key.toLowerCase(), Number(r.telegram_user_id));
    }
    if (out.size < usernames.length) {
      // Запасной путь: ник в другом регистре
      for (const u of usernames) {
        if (out.has(u.toLowerCase())) continue;
        const hit = must(await this.db.from('tg_users').select('telegram_user_id').ilike('last_username', u.replace(/_/g, '\\_')).limit(1), 'proof.ids_ci') as Array<{ telegram_user_id: number }>;
        if (hit[0]) out.set(u.toLowerCase(), Number(hit[0].telegram_user_id));
      }
    }
    return out;
  }

  async matchTeam(normalized: string): Promise<{ match: 'matched' | 'ambiguous' | 'none'; teamId: string | null }> {
    const r = must(await this.db.rpc('match_team_exact', { p_normalized: normalized }), 'proof.match') as { match: 'matched' | 'ambiguous' | 'none'; team_id?: string };
    return { match: r.match, teamId: r.team_id ?? null };
  }

  async evaluateProof(input: {
    tournamentId: string;
    bindingId: string | null;
    kind: 'submit' | 'recheck';
    chatId: number | null;
    threadId: number | null;
    messageId: number | null;
    submittedBy: number;
    teamName: string;
    teamKey: string;
    teamId: string | null;
    teamMatch: string;
    checks: Array<{ username: string | null; label: string; telegram_user_id: number | null; missing: string[]; failed: boolean }>;
    min: number;
  }): Promise<ProofEvaluation> {
    return must(
      await this.db.rpc('evaluate_proof_submission', {
        p_tournament_id: input.tournamentId,
        p_binding_id: input.bindingId,
        p_kind: input.kind,
        p_chat_id: input.chatId,
        p_thread_id: input.threadId,
        p_message_id: input.messageId,
        p_submitted_by: input.submittedBy,
        p_team_name: input.teamName,
        p_team_key: input.teamKey,
        p_team_id: input.teamId,
        p_team_match: input.teamMatch,
        p_checks: input.checks,
        p_min: input.min,
      }),
      'proof.evaluate',
    ) as ProofEvaluation;
  }

  async setProofReport(attemptId: string, report: string): Promise<void> {
    must(await this.db.rpc('set_proof_report', { p_attempt_id: attemptId, p_report: report }), 'proof.report');
  }

  async pendingProofsFor(username: string): Promise<string[]> {
    const rows = must(await this.db.rpc('pending_proofs_for_username', { p_username: username }), 'proof.pending') as Array<{ attempt_id: string }>;
    return rows.map((r) => r.attempt_id);
  }

  async proofAttempt(id: string): Promise<StoredAttempt | null> {
    return must(
      await this.db
        .from('proof_attempts')
        .select('id, tournament_id, binding_id, chat_id, thread_id, message_id, submitted_by, team_name, team_key, team_id, team_match, players, min_required, team_tag, captain_username')
        .eq('id', id)
        .maybeSingle(),
      'proof.attempt',
    ) as StoredAttempt | null;
  }

  /** Ростеры команд, стоящих в слотах группы (для перепроверки перед стартом). */
  async rostersForGroup(groupId: string): Promise<RosterForRecheck[]> {
    const slots = must(await this.db.from('group_slots').select('team_id').eq('group_id', groupId).not('team_id', 'is', null), 'proof.group_slots') as Array<{ team_id: string }>;
    const ids = slots.map((s) => s.team_id);
    if (!ids.length) return [];
    return this.rosters(this.db.from('rosters').select(ROSTER_COLUMNS).in('team_id', ids));
  }

  async rostersForTournament(tournamentId: string): Promise<RosterForRecheck[]> {
    return this.rosters(this.db.from('rosters').select(ROSTER_COLUMNS).eq('tournament_id', tournamentId).limit(150));
  }

  private async rosters(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<RosterForRecheck[]> {
    const rows = must(await query, 'proof.rosters') as Array<{
      id: string;
      tournament_id: string;
      team_key: string;
      team_name: string;
      team_id: string | null;
      team_match: string;
      captain_telegram_id: number;
      proof_attempts: { min_required: number } | null;
      roster_members: Array<{ telegram_user_id: number; username: string | null }>;
    }>;
    return rows.map((r) => ({
      id: r.id,
      tournamentId: r.tournament_id,
      teamKey: r.team_key,
      teamName: r.team_name,
      teamId: r.team_id,
      teamMatch: r.team_match,
      captainId: Number(r.captain_telegram_id),
      min: r.proof_attempts?.min_required ?? 4,
      members: r.roster_members.map((m) => ({ telegramUserId: Number(m.telegram_user_id), username: m.username })),
    }));
  }

  async proofGroupsDue(): Promise<Array<{ group_id: string; tournament_id: string; binding_id: string }>> {
    return must(await this.db.rpc('proof_groups_due', {}), 'proof.groups_due') as Array<{ group_id: string; tournament_id: string; binding_id: string }>;
  }

  async markGroupRechecked(groupId: string, problems: number): Promise<void> {
    must(await this.db.from('proof_group_rechecks').upsert({ group_id: groupId, problems, done_at: new Date().toISOString() }, { onConflict: 'group_id' }), 'proof.group_done');
  }

  // -------------------------------------------------------------------
  // Регистрация в стадию
  // -------------------------------------------------------------------

  async inviteView(qualificationId: string, miniApp: (qid: string) => string | null, siteUrl: string | null = null): Promise<InviteView | null> {
    const q = must(
      await this.db
        .from('stage_qualifications')
        .select('id, status, respond_by, stage_id, team_id, teams(name, tag), stages(name, tournaments(title))')
        .eq('id', qualificationId)
        .maybeSingle(),
      'reg.qualification',
    ) as unknown as {
      id: string;
      status: InviteView['status'];
      respond_by: string | null;
      stage_id: string;
      team_id: string;
      teams: { name: string; tag: string } | null;
      stages: { name: string; tournaments: { title: string } | null } | null;
    } | null;
    if (!q) return null;
    const [win, occ, slot] = await Promise.all([
      this.db.from('stage_registration_windows').select('closes_at').eq('stage_id', q.stage_id).maybeSingle(),
      this.db.rpc('stage_groups_occupancy', { p_stage_id: q.stage_id }),
      this.db.from('group_slots').select('group_id, ticket_token').eq('stage_id', q.stage_id).eq('team_id', q.team_id).maybeSingle(),
    ]);
    const groups = (must(occ, 'reg.occupancy') as Array<{ group_id: string; name: string; starts_at: string | null; capacity: number; filled: number }>).map((g) => ({
      id: g.group_id,
      name: g.name,
      startsAt: g.starts_at,
      capacity: g.capacity,
      filled: g.filled,
    }));
    return {
      qualificationId: q.id,
      status: q.status,
      tournamentTitle: q.stages?.tournaments?.title ?? 'Турнир',
      stageName: q.stages?.name ?? 'стадия',
      teamName: q.teams?.name ?? '—',
      teamTag: q.teams?.tag ?? '?',
      deadline: q.respond_by ?? (win.data as { closes_at: string } | null)?.closes_at ?? null,
      currentGroupId: (slot.data as { group_id: string } | null)?.group_id ?? null,
      groups,
      miniAppUrl: miniApp(q.id),
      // Билет на слот (SEC-26): страница сайта по непредсказуемому токену
      ticketUrl: siteUrl && (slot.data as { ticket_token?: string } | null)?.ticket_token ? `${siteUrl}/ticket/${(slot.data as { ticket_token: string }).ticket_token}` : null,
    };
  }

  async registerStageSlot(qualificationId: string, groupId: string, telegramUserId: number): Promise<{ ok: boolean; error?: string; group_name?: string }> {
    return must(
      await this.db.rpc('register_stage_slot', { p_qualification_id: qualificationId, p_group_id: groupId, p_telegram_user_id: telegramUserId }),
      'reg.register',
    ) as { ok: boolean; error?: string; group_name?: string };
  }

  async declineStageSlot(qualificationId: string, telegramUserId: number): Promise<{ ok: boolean; error?: string }> {
    return must(await this.db.rpc('decline_stage_slot', { p_qualification_id: qualificationId, p_telegram_user_id: telegramUserId }), 'reg.decline') as { ok: boolean; error?: string };
  }

  async processRegistrationWindows(): Promise<{ expired: number; promoted: number; invites: number }> {
    return must(await this.db.rpc('process_registration_windows', {}), 'reg.process') as { expired: number; promoted: number; invites: number };
  }

  // -------------------------------------------------------------------
  // Чаты и темы, которые видит бот; регистрация и слоты из чата; шаблоны
  // -------------------------------------------------------------------

  async upsertKnownChat(chat: { id: number; title?: string; is_forum?: boolean }, status: 'administrator' | 'member' | 'left'): Promise<void> {
    must(
      await this.db
        .from('tg_known_chats')
        .upsert({ chat_id: chat.id, title: chat.title?.slice(0, 256) ?? null, is_forum: chat.is_forum ?? false, bot_status: status }, { onConflict: 'chat_id' }),
      'known.chat',
    );
  }

  async upsertKnownTopic(chat: { id: number; title?: string; is_forum?: boolean }, threadId: number, name: string | null, closed?: boolean): Promise<void> {
    const exists = must(await this.db.from('tg_known_chats').select('chat_id').eq('chat_id', chat.id).maybeSingle(), 'known.chat_check');
    if (!exists) await this.upsertKnownChat(chat, 'member');
    const row: Record<string, unknown> = { chat_id: chat.id, thread_id: threadId };
    if (name) row.name = name.slice(0, 128);
    if (closed !== undefined) row.closed = closed;
    if (!name) {
      // Имя темы ещё не знаем: создаём запись-заглушку, имя придёт со служебным сообщением
      const known = must(await this.db.from('tg_known_topics').select('thread_id').eq('chat_id', chat.id).eq('thread_id', threadId).maybeSingle(), 'known.topic_check');
      if (known) {
        if (closed !== undefined) must(await this.db.from('tg_known_topics').update({ closed }).eq('chat_id', chat.id).eq('thread_id', threadId), 'known.topic_close');
        return;
      }
      row.name = `Тема #${threadId}`;
    }
    must(await this.db.from('tg_known_topics').upsert(row, { onConflict: 'chat_id,thread_id' }), 'known.topic');
  }

  async teamUpsert(input: { name: string; nameNorm: string; tag: string; tagNorm: string; slug: string; captainUsername: string | null; captainId: number | null }): Promise<{ ok: boolean; error?: string; team_id?: string; created?: boolean }> {
    return must(
      await this.db.rpc('bot_team_upsert', {
        p_name: input.name,
        p_name_norm: input.nameNorm,
        p_tag: input.tag,
        p_tag_norm: input.tagNorm,
        p_slug: input.slug,
        p_captain_username: input.captainUsername,
        p_captain_tg: input.captainId,
      }),
      'team.upsert',
    ) as { ok: boolean; error?: string; team_id?: string; created?: boolean };
  }

  async autoregSlot(groupId: string, teamId: string): Promise<{ ok: boolean; error?: string; slot_number?: number; group_name?: string; existing?: boolean }> {
    return must(await this.db.rpc('bot_autoreg_slot', { p_group_id: groupId, p_team_id: teamId }), 'slot.autoreg') as {
      ok: boolean;
      error?: string;
      slot_number?: number;
      group_name?: string;
      existing?: boolean;
    };
  }

  async claimSlotAt(groupId: string, teamId: string, slot: number, actor: string | null): Promise<{ ok: boolean; error?: string; group_name?: string; overflow?: boolean }> {
    return must(
      await this.db.rpc('claim_slot', { p_group_id: groupId, p_team_id: teamId, p_source: 'manual', p_allow_overflow: true, p_actor: actor, p_slot_number: slot }),
      'slot.claim',
    ) as { ok: boolean; error?: string; group_name?: string; overflow?: boolean };
  }

  async slotOccupant(groupId: string, slot: number): Promise<string | null> {
    const row = must(
      await this.db.from('group_slots').select('teams(name)').eq('group_id', groupId).eq('slot_number', slot).not('team_id', 'is', null).maybeSingle(),
      'slot.occupant',
    ) as unknown as { teams: { name: string } | null } | null;
    return row?.teams?.name ?? null;
  }

  async releaseSlotNumber(groupId: string, slot: number): Promise<{ ok: boolean; error?: string; team_name?: string; team_id?: string }> {
    return must(await this.db.rpc('bot_slot_release_number', { p_group_id: groupId, p_slot_number: slot }), 'slot.release') as {
      ok: boolean;
      error?: string;
      team_name?: string;
      team_id?: string;
    };
  }

  async setSlotVip(groupId: string, slot: number, on: boolean): Promise<{ ok: boolean; error?: string; team_name?: string }> {
    return must(await this.db.rpc('bot_slot_set_vip', { p_group_id: groupId, p_slot_number: slot, p_vip: on }), 'slot.vip') as { ok: boolean; error?: string; team_name?: string };
  }

  async groupInfo(groupId: string): Promise<{ id: string; name: string; tournament_id: string; starts_at: string | null; capacity: number; auto_slot_from: number; stageName: string; tournamentTitle: string; ownerId: string } | null> {
    const g = must(
      await this.db.from('groups').select('id, name, tournament_id, starts_at, capacity, auto_slot_from, stages(name), tournaments(title, owner_id)').eq('id', groupId).maybeSingle(),
      'group.info',
    ) as unknown as {
      id: string;
      name: string;
      tournament_id: string;
      starts_at: string | null;
      capacity: number;
      auto_slot_from: number;
      stages: { name: string } | null;
      tournaments: { title: string; owner_id: string } | null;
    } | null;
    if (!g) return null;
    return { ...g, stageName: g.stages?.name ?? '', tournamentTitle: g.tournaments?.title ?? '', ownerId: g.tournaments?.owner_id ?? '' };
  }

  /** Тимлист группы изменился из чата: обновить опубликованные списки во всех привязанных темах. */
  async refreshTeamlist(groupId: string, tournamentId: string, env: { maxAttempts: number; jitterMaxMs: number }): Promise<void> {
    const rows = must(
      await this.db.from('tg_chat_bindings').select('id, chat_id').eq('group_id', groupId).eq('purpose', 'teamlist').eq('is_active', true).limit(20),
      'teamlist.refresh_bindings',
    ) as Array<{ id: string; chat_id: number }>;
    for (const b of rows) {
      await this.enqueue({
        kind: 'teamlist_publish',
        payload: { group_id: groupId, binding_id: b.id },
        priority: 60,
        chatId: Number(b.chat_id),
        tournamentId,
        dedupeKey: `teamlist:${groupId}:${b.id}`,
        maxAttempts: env.maxAttempts,
        jitterMaxMs: env.jitterMaxMs,
      });
    }
  }

  async setAttemptHeader(attemptId: string, tag: string | null, captain: string | null): Promise<void> {
    if (!tag && !captain) return;
    must(await this.db.from('proof_attempts').update({ team_tag: tag, captain_username: captain }).eq('id', attemptId), 'proof.header');
  }

  async setAutoregGroup(bindingId: string, groupId: string | null): Promise<void> {
    must(await this.db.from('proof_settings').update({ autoreg_group_id: groupId }).eq('binding_id', bindingId), 'proof.autoreg');
  }

  /** ID сообщения, которое отправила задача очереди (для замены прошлого отчёта). */
  async outboxMessageId(jobId: number): Promise<number | null> {
    const row = must(await this.db.from('bot_outbox').select('telegram_message_id, status').eq('id', jobId).maybeSingle(), 'outbox.message') as {
      telegram_message_id: number | null;
      status: string;
    } | null;
    return row?.telegram_message_id ? Number(row.telegram_message_id) : null;
  }

  async cancelPendingJob(jobId: number): Promise<boolean> {
    const rows = must(await this.db.from('bot_outbox').update({ status: 'cancelled' }).eq('id', jobId).eq('status', 'pending').select('id'), 'outbox.cancel') as unknown[];
    return rows.length > 0;
  }

  /** Капитаны команд группы с известным Telegram ID (для ID и пароля в личку). */
  async captainIdsOfGroup(groupId: string): Promise<number[]> {
    const slots = must(await this.db.from('group_slots').select('team_id').eq('group_id', groupId).not('team_id', 'is', null), 'lobby.dm_slots') as Array<{ team_id: string }>;
    if (!slots.length) return [];
    const caps = must(
      await this.db.from('team_captains').select('telegram_user_id').in('team_id', slots.map((x) => x.team_id)).not('telegram_user_id', 'is', null),
      'lobby.dm_captains',
    ) as Array<{ telegram_user_id: number }>;
    return [...new Set(caps.map((c) => Number(c.telegram_user_id)))];
  }

  /** Данные для «вы зарегистрированы»: команда, слот, группа, турнир и капчат. */
  async regWelcomeData(slotId: string): Promise<RegWelcomeData | null> {
    const row = must(
      await this.db
        .from('group_slots')
        .select('id, slot_number, team_id, group_id, teams(name, tag), groups(id, name, starts_at, stages(name), tournaments(title, slug, captain_chat_url, organizer_url, publish_status))')
        .eq('id', slotId)
        .maybeSingle(),
      'welcome.load',
    ) as unknown as {
      slot_number: number;
      team_id: string | null;
      group_id: string;
      teams: { name: string; tag: string } | null;
      groups: { id: string; name: string; starts_at: string | null; stages: { name: string } | null; tournaments: { title: string; slug: string; captain_chat_url: string | null; organizer_url: string | null; publish_status: string } | null } | null;
    } | null;
    if (!row?.team_id || !row.teams || !row.groups?.tournaments) return null;
    return {
      teamName: row.teams.name,
      teamTag: row.teams.tag,
      slot: row.slot_number,
      groupId: row.group_id,
      groupName: row.groups.name,
      startsAt: row.groups.starts_at,
      stageName: row.groups.stages?.name ?? '',
      tournamentTitle: row.groups.tournaments.title,
      tournamentSlug: row.groups.tournaments.publish_status === 'published' ? row.groups.tournaments.slug : null,
      captainChatUrl: row.groups.tournaments.captain_chat_url,
      organizerUrl: row.groups.tournaments.organizer_url,
    };
  }

  async deliveryPref(telegramUserId: number): Promise<'bot' | 'chat'> {
    const row = must(await this.db.from('tg_users').select('delivery_pref').eq('telegram_user_id', telegramUserId).maybeSingle(), 'tg_users.pref') as { delivery_pref: string } | null;
    return row?.delivery_pref === 'chat' ? 'chat' : 'bot';
  }

  async setDeliveryPref(telegramUserId: number, pref: 'bot' | 'chat'): Promise<void> {
    must(await this.db.from('tg_users').update({ delivery_pref: pref }).eq('telegram_user_id', telegramUserId), 'tg_users.pref_set');
  }

  /** Турниры для ссылок регистрации: только опубликованные. */
  async publishedTournaments(ids: readonly string[]): Promise<Array<{ id: string; title: string; slug: string }>> {
    if (!ids.length) return [];
    return must(await this.db.from('tournaments').select('id, title, slug').in('id', ids).eq('publish_status', 'published'), 'tournaments.published') as Array<{ id: string; title: string; slug: string }>;
  }

  /* ---------- Ежедневный бэкап ---------- */

  async backupTables(): Promise<string[]> {
    return must(await this.db.rpc('backup_tables'), 'backup.tables') as string[];
  }

  async backupTable(table: string): Promise<unknown[]> {
    return must(await this.db.rpc('backup_table', { p_table: table }), 'backup.table') as unknown[];
  }

  async lastBackupOkAt(): Promise<string | null> {
    const rows = must(await this.db.from('backup_runs').select('started_at').eq('ok', true).order('started_at', { ascending: false }).limit(1), 'backup.last') as Array<{ started_at: string }>;
    return rows[0]?.started_at ?? null;
  }

  async lastBackupAttemptAt(): Promise<string | null> {
    const rows = must(await this.db.from('backup_runs').select('started_at').order('started_at', { ascending: false }).limit(1), 'backup.last_try') as Array<{ started_at: string }>;
    return rows[0]?.started_at ?? null;
  }

  async backupStarted(): Promise<number> {
    return (must(await this.db.from('backup_runs').insert({}).select('id').single(), 'backup.start') as { id: number }).id;
  }

  async backupFinished(id: number, r: { ok: boolean; bytes?: number; tables?: number; rows?: number; error?: string }): Promise<void> {
    must(
      await this.db
        .from('backup_runs')
        .update({ finished_at: new Date().toISOString(), ok: r.ok, bytes: r.bytes ?? null, tables: r.tables ?? null, rows: r.rows ?? null, error: r.error?.slice(0, 500) ?? null })
        .eq('id', id),
      'backup.finish',
    );
  }

  /** Telegram владельцев платформы (привязанных к панели) — получатели бэкапа по умолчанию. */
  async ownerTelegramIds(): Promise<number[]> {
    const rows = must(await this.db.from('tg_organizers').select('telegram_user_id, app_users!inner(role, is_active)').eq('app_users.role', 'owner').eq('app_users.is_active', true), 'backup.owners') as unknown as Array<{ telegram_user_id: number }>;
    return [...new Set(rows.map((r) => Number(r.telegram_user_id)).filter((n) => n > 0))];
  }

  async startedBot(telegramUserId: number): Promise<boolean> {
    const row = must(await this.db.from('tg_users').select('started_bot, blocked_bot').eq('telegram_user_id', telegramUserId).maybeSingle(), 'tg_users.started') as {
      started_bot: boolean;
      blocked_bot: boolean;
    } | null;
    return Boolean(row?.started_bot && !row.blocked_bot);
  }

  async linkedUserId(telegramUserId: number): Promise<string | null> {
    const rows = must(await this.db.from('tg_organizers').select('user_id').eq('telegram_user_id', telegramUserId).limit(1), 'link.user') as Array<{ user_id: string }>;
    return rows[0]?.user_id ?? null;
  }

  private readonly templateCache = new Map<string, { at: number; value: Partial<Record<string, string>> }>();

  async templatesFor(userId: string): Promise<Partial<Record<string, string>>> {
    const hit = this.templateCache.get(userId);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    const rows = must(await this.db.from('bot_templates').select('kind, html').eq('user_id', userId), 'templates.load') as Array<{ kind: string; html: string }>;
    const value = Object.fromEntries(rows.map((r) => [r.kind, r.html]));
    this.templateCache.set(userId, { at: Date.now(), value });
    if (this.templateCache.size > 500) this.templateCache.clear();
    return value;
  }

  async saveTemplate(userId: string, kind: string, html: string): Promise<void> {
    must(await this.db.from('bot_templates').upsert({ user_id: userId, kind, html }, { onConflict: 'user_id,kind' }), 'templates.save');
    this.templateCache.delete(userId);
  }

  async deleteTemplate(userId: string, kind: string): Promise<void> {
    must(await this.db.from('bot_templates').delete().eq('user_id', userId).eq('kind', kind), 'templates.delete');
    this.templateCache.delete(userId);
  }

  // -------------------------------------------------------------------
  // Оплаты слотов: закрытая группа (/payments), чеки и лист Google на турнир
  // -------------------------------------------------------------------

  private paymentChatCache: { at: number; rows: Map<string, PaymentChat> } | null = null;

  async paymentChat(chatId: number, threadId: number | null): Promise<PaymentChat | null> {
    if (!this.paymentChatCache || Date.now() - this.paymentChatCache.at > 60_000) {
      const rows = must(await this.db.from('payment_chats').select('chat_id, thread_key, user_id, tournament_id, stage_id').limit(1000), 'payments.chats') as Array<{
        chat_id: number;
        thread_key: number;
        user_id: string;
        tournament_id: string | null;
        stage_id: string | null;
      }>;
      this.paymentChatCache = {
        at: Date.now(),
        rows: new Map(rows.map((r) => [`${r.chat_id}:${r.thread_key}`, { userId: r.user_id, tournamentId: r.tournament_id, stageId: r.stage_id }])),
      };
    }
    return this.paymentChatCache.rows.get(`${chatId}:${threadId ?? 0}`) ?? null;
  }

  async bindPaymentChat(chatId: number, threadId: number | null, userId: string, tournamentId: string | null, stageId: string | null): Promise<void> {
    must(
      await this.db
        .from('payment_chats')
        .upsert({ chat_id: chatId, thread_key: threadId ?? 0, user_id: userId, tournament_id: tournamentId, stage_id: stageId }, { onConflict: 'chat_id,thread_key' }),
      'payments.bind',
    );
    this.paymentChatCache = null;
  }

  async unbindPaymentChat(chatId: number, threadId: number | null): Promise<void> {
    must(await this.db.from('payment_chats').delete().eq('chat_id', chatId).eq('thread_key', threadId ?? 0), 'payments.unbind');
    this.paymentChatCache = null;
  }

  async stagesOf(tournamentId: string): Promise<Array<{ id: string; title: string }>> {
    const rows = must(await this.db.from('stages').select('id, name, position').eq('tournament_id', tournamentId).order('position'), 'payments.stages') as Array<{ id: string; name: string }>;
    return rows.map((r) => ({ id: r.id, title: r.name }));
  }

  /** Слот команды в стадии (группа и номер) — чтобы оплата была видна у слота. */
  async teamSlotInStage(stageId: string, teamId: string): Promise<{ groupId: string; slot: number } | null> {
    const row = must(await this.db.from('group_slots').select('group_id, slot_number').eq('stage_id', stageId).eq('team_id', teamId).maybeSingle(), 'payments.slot') as {
      group_id: string;
      slot_number: number;
    } | null;
    return row ? { groupId: row.group_id, slot: row.slot_number } : null;
  }

  async insertPayments(rows: Array<Record<string, unknown>>): Promise<number> {
    if (!rows.length) return 0;
    const inserted = must(
      await this.db.from('slot_payments').upsert(rows, { onConflict: 'source_chat_id,source_message_id,team_name,amount', ignoreDuplicates: true }).select('id'),
      'payments.insert',
    ) as unknown[];
    return inserted.length;
  }

  async uploadReceipt(path: string, bytes: Uint8Array, contentType: string): Promise<boolean> {
    const { error } = await this.db.storage.from('payment-receipts').upload(path, bytes, { contentType, upsert: false });
    if (error) logger.warn('payments.receipt_upload_failed', { message: error.message.slice(0, 80) });
    return !error;
  }

  /** Турниры, чей лист пора пересобрать (у владельца включена таблица). */
  async sheetsToRebuild(limit = 10): Promise<Array<{ tournamentId: string; ownerId: string; spreadsheetId: string; dirtyAt: string }>> {
    const settings = must(await this.db.from('payment_settings').select('user_id, spreadsheet_id').eq('enabled', true).not('spreadsheet_id', 'is', null).limit(500), 'payments.settings') as Array<{
      user_id: string;
      spreadsheet_id: string;
    }>;
    if (!settings.length) return [];
    const bySheet = new Map(settings.map((r) => [r.user_id, r.spreadsheet_id]));
    const rows = must(
      await this.db
        .from('payment_sheet_state')
        .select('tournament_id, dirty_at, synced_at, attempts, tournaments!inner(owner_id)')
        .lt('attempts', 8)
        .in('tournaments.owner_id', [...bySheet.keys()])
        .order('dirty_at')
        .limit(100),
      'payments.state',
    ) as unknown as Array<{ tournament_id: string; dirty_at: string; synced_at: string | null; tournaments: { owner_id: string } }>;
    return rows
      .filter((r) => !r.synced_at || r.synced_at < r.dirty_at)
      .slice(0, limit)
      .map((r) => ({ tournamentId: r.tournament_id, ownerId: r.tournaments.owner_id, spreadsheetId: bySheet.get(r.tournaments.owner_id) as string, dirtyAt: r.dirty_at }));
  }

  async tournamentSheetData(tournamentId: string): Promise<SheetSource | null> {
    const t = must(await this.db.from('tournaments').select('title').eq('id', tournamentId).maybeSingle(), 'payments.t') as { title: string } | null;
    if (!t) return null;
    const [stages, payments] = await Promise.all([
      this.db.from('stages').select('id, name, position').eq('tournament_id', tournamentId).order('position'),
      this.db
        .from('slot_payments')
        .select('stage_id, team_name, amount, currency, payer, note, paid_at, receipt_token, receipt_path, groups(name)')
        .eq('tournament_id', tournamentId)
        .order('paid_at')
        .limit(5000),
    ]);
    return {
      title: t.title,
      stages: (must(stages, 'payments.sheet_stages') as Array<{ id: string; name: string }>).map((x) => ({ id: x.id, name: x.name })),
      payments: (must(payments, 'payments.sheet_rows') as unknown as Array<SheetSource['payments'][number] & { groups: { name: string } | null }>).map((p) => ({
        ...p,
        amount: Number(p.amount),
        group_name: p.groups?.name ?? null,
      })),
    };
  }

  /** Лист собран: отметка ставится временем начала сборки (правка во время сборки — пересоберём снова). */
  async markSheetSynced(tournamentId: string, dirtyAt: string): Promise<void> {
    must(await this.db.from('payment_sheet_state').update({ synced_at: dirtyAt, attempts: 0, last_error: null }).eq('tournament_id', tournamentId), 'payments.synced');
  }

  async markSheetFailed(tournamentId: string, error: string): Promise<void> {
    must(await this.db.rpc('payment_sheet_failed', { p_tournament_id: tournamentId, p_error: error.slice(0, 300) }), 'payments.failed');
  }

  async setPaymentSheetError(userId: string, error: string | null): Promise<void> {
    must(await this.db.from('payment_settings').update({ last_error: error ? error.slice(0, 300) : null }).eq('user_id', userId), 'payments.settings_error');
  }

  async audit(entry: {
    actorUserId: string | null;
    telegramId: number;
    action: string;
    objectType: string;
    objectId?: string | null;
    tournamentId?: string | null;
    after?: Record<string, unknown>;
  }): Promise<void> {
    const { error } = await this.db.from('audit_log').insert({
      actor_user_id: entry.actorUserId,
      actor_role: 'telegram',
      actor_telegram_id: entry.telegramId,
      action: entry.action,
      object_type: entry.objectType,
      object_id: entry.objectId ?? null,
      tournament_id: entry.tournamentId ?? null,
      after_data: entry.after ?? null,
    });
    // Сбой аудита не ломает действие, но обязан быть виден в логах (SEC-17)
    if (error) logger.error('audit.write_failed', { action: entry.action, code: error.code });
  }
}
