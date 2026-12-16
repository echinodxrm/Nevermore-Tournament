import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgMessage } from '../telegram/telegram-update.schemas.ts';
import type { ProofChannel, ProofSettings } from '../data/bot-data.service.ts';
import { threadOf } from '../telegram/telegram-update.schemas.ts';
import { bold, code, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { replyTo } from '../updates/replies.service.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { parseSubmission } from './proof-submission.parser.ts';
import { PARSE_ERRORS } from './proof-report.renderer.ts';
import { proofAttemptAllowed, recheckRosters, runProof } from './proof.service.ts';
import { submissionFingerprint } from './proof-antispam.policy.ts';

/**
 * /proof в теме турнира: настройка (каналы, минимум, максимум, перепроверка), приём заявок,
 * /recheck. Права: привязанный аккаунт + администратор чата + proofs.review в турнире.
 */
export type ProofSetupArgs = { channels: string[]; min: number; max: number; recheck: number };

export function parseProofArgs(args: string[]): { ok: true; value: ProofSetupArgs } | { ok: false; error: string } {
  const channels: string[] = [];
  let min = 4;
  let max = 10;
  let recheck = 30;
  for (const a of args) {
    const kv = /^(min|max|recheck)=(\d{1,3})$/i.exec(a);
    if (kv) {
      const v = Number(kv[2]);
      const key = (kv[1] as string).toLowerCase();
      if (key === 'min') min = v;
      else if (key === 'max') max = v;
      else recheck = v;
      continue;
    }
    if (/^@[A-Za-z0-9_]{4,32}$/.test(a) || /^-100\d{5,15}$/.test(a)) {
      if (!channels.includes(a)) channels.push(a);
      continue;
    }
    return { ok: false, error: `Не понял «${a}». Формат: /proof @канал1 @канал2 min=4 max=10 recheck=30` };
  }
  if (channels.length === 0) return { ok: false, error: 'Укажите хотя бы один канал: /proof @канал min=4' };
  if (channels.length > 5) return { ok: false, error: 'Не больше 5 каналов' };
  if (min < 1 || min > 10) return { ok: false, error: 'min — от 1 до 10' };
  if (max < min || max > 15) return { ok: false, error: 'max — от min до 15' };
  if (recheck > 240) return { ok: false, error: 'recheck — от 0 до 240 минут (0 — без перепроверки)' };
  return { ok: true, value: { channels, min, max, recheck } };
}

// Настройка ждёт выбора турнира (если турниров несколько) — 10 минут
const pendingSetup = new Map<string, { value: ProofSetupArgs & { resolved: ProofChannel[] }; at: number }>();
const settingsCache = new Map<string, { settings: ProofSettings | null; at: number }>();
const CACHE_MS = 60_000;

const key = (chatId: number, thread: number | null, userId?: number) => `${chatId}:${thread ?? 0}${userId ? `:${userId}` : ''}`;

export function forgetProofSettings(chatId: number, thread: number | null): void {
  settingsCache.delete(key(chatId, thread));
}

async function settingsFor(ctx: BotContext, chatId: number, thread: number | null): Promise<ProofSettings | null> {
  const k = key(chatId, thread);
  const hit = settingsCache.get(k);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.settings;
  const settings = await ctx.data.proofSettingsForThread(chatId, thread);
  settingsCache.set(k, { settings, at: Date.now() });
  if (settingsCache.size > 2000) settingsCache.clear();
  return settings;
}

/** Каналы: проверяем, что они существуют и бот в них администратор (иначе getChatMember не работает). */
async function resolveChannels(ctx: BotContext, refs: string[]): Promise<{ ok: true; channels: ProofChannel[] } | { ok: false; error: string }> {
  const out: ProofChannel[] = [];
  for (const ref of refs) {
    const chat = await ctx.api.service<{ id: number; title?: string; username?: string }>('getChat', { chat_id: ref });
    if (!chat.ok) return { ok: false, error: `Канал ${escapeHtml(ref)} не найден или бот в нём не состоит` };
    const me = await ctx.api.service<{ status: string }>('getChatMember', { chat_id: chat.result.id, user_id: ctx.botId });
    if (!me.ok || (me.result.status !== 'administrator' && me.result.status !== 'creator')) {
      return { ok: false, error: `Сделайте бота администратором ${escapeHtml(ref)} — иначе Telegram не даст проверить подписку` };
    }
    out.push({ chat_id: chat.result.id, title: chat.result.username ? `@${chat.result.username}` : (chat.result.title ?? ref).slice(0, 60) });
  }
  return { ok: true, channels: out };
}

async function finishSetup(ctx: BotContext, m: { chat: { id: number; title?: string }; message_id: number }, thread: number | null, userId: number, tournamentId: string, value: ProofSetupArgs & { resolved: ProofChannel[] }) {
  const access = await ctx.data.access(userId, tournamentId, 'proofs.review');
  if (!access.ok) return replyTo(ctx, m, thread, 'Недостаточно прав на пруфы в этом турнире.');
  const bindingId = await ctx.data.upsertBinding({
    chatId: m.chat.id,
    threadId: thread,
    purpose: 'proof',
    tournamentId,
    groupId: null,
    label: thread ? `тема #${thread}` : 'общий чат',
    chatTitle: m.chat.title ?? null,
    userId: access.user_id ?? null,
    telegramId: userId,
  });
  await ctx.data.saveProofSettings({ bindingId, tournamentId, channels: value.resolved, min: value.min, max: value.max, recheckMinutes: value.recheck, telegramId: userId });
  forgetProofSettings(m.chat.id, thread);
  const title = (await ctx.data.tournamentTitle(tournamentId)) ?? 'турнир';
  await replyTo(
    ctx,
    m,
    thread,
    [
      `✅ Тема принимает пруфы турнира ${bold(title)}.`,
      `Каналы: ${value.resolved.map((c) => escapeHtml(c.title)).join(', ')}`,
      `Минимум подтверждённых: ${value.min}, игроков в заявке до ${value.max}.`,
      value.recheck > 0 ? `Перепроверка за ${value.recheck} мин до старта группы.` : 'Перепроверка перед стартом выключена.',
      '',
      'Формат заявки:',
      code('НАЗВАНИЕ | ТЕГ | @капитан'),
      code('@игрок1'),
      code('@игрок2 …'),
      '',
      `Авторегистрация в группу: ${code('/autoreg')} — засчитанные команды сразу встанут в тимлист.`,
    ].join('\n'),
  );
}

export async function handleProofCommand(ctx: BotContext, m: TgMessage, args: string[], denied: string | null): Promise<void> {
  const thread = threadOf(m);
  if (denied) return replyTo(ctx, m, thread, denied);
  const from = m.from;
  if (!from) return;
  if (args.length === 0) {
    const s = await settingsFor(ctx, m.chat.id, thread);
    return replyTo(
      ctx,
      m,
      thread,
      s
        ? `Пруфы: каналы ${s.channels.map((c) => escapeHtml(c.title)).join(', ')}, минимум ${s.min} из до ${s.max}, перепроверка ${s.recheckMinutes} мин. Изменить: ${code('/proof @канал min=4 max=10 recheck=30')}`
        : `Настройка: ${code('/proof @канал1 @канал2 min=4 max=10 recheck=30')}`,
    );
  }
  const parsed = parseProofArgs(args);
  if (!parsed.ok) return replyTo(ctx, m, thread, escapeHtml(parsed.error));
  const channels = await resolveChannels(ctx, parsed.value.channels);
  if (!channels.ok) return replyTo(ctx, m, thread, channels.error);
  const value = { ...parsed.value, resolved: channels.channels };
  const tournaments = await ctx.data.listTournaments(from.id, 'proofs.review');
  if (tournaments.length === 0) return replyTo(ctx, m, thread, 'Нет активных турниров, где вам можно проверять пруфы.');
  if (tournaments.length === 1) return finishSetup(ctx, m, thread, from.id, (tournaments[0] as { id: string }).id, value);
  pendingSetup.set(key(m.chat.id, thread, from.id), { value, at: Date.now() });
  await replyTo(
    ctx,
    m,
    thread,
    'Для какого турнира принимать пруфы в этой теме?',
    tournaments.map((t) => [{ text: t.title.slice(0, 60), callback_data: `pf_t:${t.id}` }]),
  );
}

/** Нажатие «турнир» после /proof. true — обработано. */
export async function handleProofTournamentCallback(ctx: BotContext, cb: { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number; title?: string; type: string }; message_thread_id?: number; is_topic_message?: boolean } }): Promise<boolean> {
  const m = /^pf_t:([0-9a-f-]{36})$/.exec(cb.data ?? '');
  if (!m || !cb.message) return false;
  const thread = cb.message.is_topic_message && cb.message.message_thread_id ? cb.message.message_thread_id : null;
  const pending = pendingSetup.get(key(cb.message.chat.id, thread, cb.from.id));
  if (!pending || Date.now() - pending.at > 10 * 60_000) {
    await ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id, text: 'Настройка устарела — отправьте /proof ещё раз', show_alert: true });
    return true;
  }
  if (!(await ctx.admins.isAdmin(cb.message.chat.id, cb.from.id))) {
    await ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id, text: 'Только администраторы чата', show_alert: true });
    return true;
  }
  pendingSetup.delete(key(cb.message.chat.id, thread, cb.from.id));
  await ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id });
  await finishSetup(ctx, cb.message, thread, cb.from.id, m[1] as string, pending.value);
  return true;
}

/** Обычное сообщение в группе: если тема принимает пруфы — это заявка. */
export async function handleProofMessage(ctx: BotContext, m: TgMessage): Promise<boolean> {
  if (!m.from || !m.text) return false;
  const thread = threadOf(m);
  const settings = await settingsFor(ctx, m.chat.id, thread);
  if (!settings) return false;
  const parsed = parseSubmission(m.text, m.entities, { botUsername: ctx.env.TELEGRAM_BOT_USERNAME, maxPlayers: settings.max });
  if (!parsed.ok) {
    // Обсуждение в теме пруфов без @упоминаний — не заявка, молчим
    if (parsed.error === 'no_players' || parsed.error === 'empty') return true;
    await replyTo(ctx, m, thread, PARSE_ERRORS[parsed.error] ?? 'Не понял заявку');
    return true;
  }
  const verdict = ctx.antispam.check(`${m.chat.id}:${thread ?? 0}`, m.from.id, submissionFingerprint(m.text), Date.now());
  if (verdict === 'duplicate' || verdict === 'cooldown_silent') return true;
  if (verdict === 'cooldown') {
    await replyTo(ctx, m, thread, 'Подождите 20 секунд перед следующей заявкой — прошлую я уже проверяю.');
    return true;
  }
  if (!proofAttemptAllowed(m.from.id, Date.now())) {
    await replyTo(ctx, m, thread, 'Слишком много заявок подряд. Следующую можно отправить через пару минут.');
    return true;
  }
  if (!(await ctx.data.ownerSubscriptionActive(settings.tournamentId))) {
    await replyTo(ctx, m, thread, 'Подписка организатора истекла — пруфы сейчас не принимаются.');
    return true;
  }
  await ctx.data.touchTgUser(m.from, false);
  await runProof(ctx, {
    settings,
    kind: 'submit',
    teamName: parsed.value.teamName,
    tag: parsed.value.tag,
    captain: parsed.value.captain,
    players: parsed.value.players,
    sender: { id: m.from.id, ...(m.from.username ? { username: m.from.username } : {}) },
    replyTo: { chatId: m.chat.id, threadId: thread, messageId: m.message_id },
  });
  return true;
}

/** /recheck в теме пруфов: перепроверить все закреплённые составы турнира (в фоне). */
export async function handleRecheckCommand(ctx: BotContext, m: TgMessage, denied: string | null): Promise<void> {
  const thread = threadOf(m);
  if (denied) return replyTo(ctx, m, thread, denied);
  if (!m.from) return;
  const settings = await settingsFor(ctx, m.chat.id, thread);
  if (!settings) return replyTo(ctx, m, thread, 'Эта тема не принимает пруфы. Настройка: /proof @канал min=4');
  const access = await ctx.data.access(m.from.id, settings.tournamentId, 'proofs.review');
  if (!access.ok) return replyTo(ctx, m, thread, 'Недостаточно прав на пруфы в этом турнире.');
  const rosters = await ctx.data.rostersForTournament(settings.tournamentId);
  if (rosters.length === 0) return replyTo(ctx, m, thread, 'Засчитанных составов пока нет.');
  await replyTo(ctx, m, thread, `🔁 Перепроверяю ${rosters.length} составов, отчёты по проблемным придут сюда.`);
  void recheckRosters(ctx, settings, rosters, false)
    .then((problems) => replyTo(ctx, m, thread, problems === 0 ? '✅ Перепроверка завершена: проблем нет.' : `Перепроверка завершена: проблемы у ${problems} команд.`))
    .catch((error: unknown) => logger.error('proof.recheck_failed', { error }));
}

/** Раз в минуту: перепроверка составов перед стартом группы (за recheck_minutes). */
export function startProofRechecker(ctx: BotContext, signal: AbortSignal, sleep: (ms: number, s: AbortSignal) => Promise<void>): Promise<void> {
  return (async () => {
    while (!signal.aborted) {
      try {
        for (const due of await ctx.data.proofGroupsDue()) {
          const settings = await ctx.data.proofSettingsForBinding(due.binding_id);
          if (!settings) {
            await ctx.data.markGroupRechecked(due.group_id, 0);
            continue;
          }
          const rosters = await ctx.data.rostersForGroup(due.group_id);
          const problems = await recheckRosters(ctx, settings, rosters, true);
          await ctx.data.markGroupRechecked(due.group_id, problems);
          logger.info('proof.group_rechecked', { rosters: rosters.length, problems });
        }
      } catch (error) {
        logger.error('proof.rechecker_failed', { error });
      }
      await sleep(60_000, signal);
    }
  })();
}

/** /autoreg в теме пруфов: выбрать группу, куда засчитанные заявки вписываются сами. */
export async function handleAutoregCommand(ctx: BotContext, m: TgMessage, denied: string | null): Promise<void> {
  const thread = threadOf(m);
  if (denied) return replyTo(ctx, m, thread, denied);
  if (!m.from) return;
  const settings = await settingsFor(ctx, m.chat.id, thread);
  if (!settings) return replyTo(ctx, m, thread, `Сначала настройте пруфы в этой теме: ${code('/proof @канал min=4')}`);
  const access = await ctx.data.access(m.from.id, settings.tournamentId, 'slots.edit');
  if (!access.ok) return replyTo(ctx, m, thread, 'Нет права менять слоты в этом турнире.');
  const groups = await ctx.data.listGroups(settings.tournamentId);
  if (!groups.length) return replyTo(ctx, m, thread, 'В турнире пока нет групп.');
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < groups.length && rows.length < 14; i += 2) {
    rows.push(groups.slice(i, i + 2).map((g) => ({ text: `${g.stageName} · ${g.name}`.slice(0, 60), callback_data: `ar_g:${g.id}` })));
  }
  rows.push([{ text: '⛔ Выключить авторегистрацию', callback_data: 'ar_off' }]);
  const current = settings.autoregGroupId ? groups.find((g) => g.id === settings.autoregGroupId) : null;
  await replyTo(
    ctx,
    m,
    thread,
    `${current ? `Сейчас: ${bold(`${current.stageName} · ${current.name}`)}\n` : ''}В какую группу вписывать засчитанные команды? Слоты — с номера из настроек группы (по умолчанию с 3-го) до её вместимости.`,
    rows,
  );
}

/** Кнопки /autoreg. true — обработано. */
export async function handleAutoregCallback(ctx: BotContext, cb: { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number; type: string }; message_thread_id?: number; is_topic_message?: boolean } }): Promise<boolean> {
  const data = cb.data ?? '';
  const pick = /^ar_g:([0-9a-f-]{36})$/.exec(data);
  if ((!pick && data !== 'ar_off') || !cb.message) return false;
  const answer = (text?: string) => ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text, show_alert: true } : {}) });
  const thread = cb.message.is_topic_message && cb.message.message_thread_id ? cb.message.message_thread_id : null;
  if (!(await ctx.admins.isAdmin(cb.message.chat.id, cb.from.id))) {
    await answer('Только администраторы чата');
    return true;
  }
  const settings = await settingsFor(ctx, cb.message.chat.id, thread);
  if (!settings) {
    await answer('Тема больше не принимает пруфы');
    return true;
  }
  const access = await ctx.data.access(cb.from.id, settings.tournamentId, 'slots.edit');
  if (!access.ok) {
    await answer('Нет права менять слоты');
    return true;
  }
  const groupId = pick ? (pick[1] as string) : null;
  if (groupId) {
    const group = await ctx.data.groupInfo(groupId);
    if (!group || group.tournament_id !== settings.tournamentId) {
      await answer('Группа не из этого турнира');
      return true;
    }
  }
  await ctx.data.setAutoregGroup(settings.bindingId, groupId);
  forgetProofSettings(cb.message.chat.id, thread);
  await ctx.data.audit({
    actorUserId: access.user_id ?? null,
    telegramId: cb.from.id,
    action: 'proof.autoreg_set',
    objectType: 'tg_binding',
    objectId: settings.bindingId,
    tournamentId: settings.tournamentId,
    after: { group_id: groupId },
  });
  await answer();
  const group = groupId ? await ctx.data.groupInfo(groupId) : null;
  await ctx.data.enqueue({
    kind: 'edit_text',
    payload: {
      chat_id: cb.message.chat.id,
      message_id: cb.message.message_id,
      text: group
        ? `✅ Авторегистрация: засчитанные команды встают в ${bold(`${group.stageName} · ${group.name}`)}, слоты ${group.auto_slot_from}–${group.capacity}.`
        : 'Авторегистрация выключена: заявки только проверяются.',
    },
    priority: 90,
    chatId: cb.message.chat.id,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: 0,
  });
  return true;
}
