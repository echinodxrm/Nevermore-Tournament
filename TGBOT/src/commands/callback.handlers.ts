import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgCallback } from '../telegram/telegram-update.schemas.ts';
import { threadOf } from '../telegram/telegram-update.schemas.ts';
import { bold, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { editPrompt } from '../updates/replies.service.ts';
import { decodeCallback, encodeCallback } from './callback-data.codec.ts';
import { groupsKeyboard } from './command.handlers.ts';
import { handleAdventCallback } from './advent.handlers.ts';
import { handleRegistrationCallback } from '../registration/registration.handlers.ts';
import { handleAutoregCallback, handleProofTournamentCallback } from '../proof/proof.handlers.ts';
import { handlePaymentsCallback } from '../payments/payment.handlers.ts';
import { organizerChatSetupText, proofHowToText } from '../render/home.renderer.ts';
import { replyTo } from '../updates/replies.service.ts';
import { renderTeamlist } from '../render/teamlist.renderer.ts';

/**
 * Нажатия inline-кнопок. callback_data несёт только id; кто нажал, его права и статус
 * администратора проверяются заново при каждом нажатии (SEC-13).
 */
async function answer(ctx: BotContext, cb: TgCallback, text?: string, alert = false): Promise<void> {
  await ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text: text.slice(0, 200), show_alert: alert } : {}) });
}

/** Кнопки-подсказки главного меню (только в личке): «Как сдать пруф», «Как настроить чат». */
async function handleHomeCallback(ctx: BotContext, cb: TgCallback): Promise<boolean> {
  if (cb.data !== 'hm:proof' && cb.data !== 'hm:chat') return false;
  await answer(ctx, cb);
  if (!cb.message || cb.message.chat.type !== 'private') return true;
  await replyTo(ctx, cb.message, null, cb.data === 'hm:proof' ? proofHowToText() : organizerChatSetupText());
  return true;
}

/** «Не присылать рассылки» под массовым сообщением: выключает рассылки этому человеку. */
async function handleBroadcastCallback(ctx: BotContext, cb: TgCallback): Promise<boolean> {
  if (cb.data !== 'bc:off' && cb.data !== 'bc:on') return false;
  const on = cb.data === 'bc:on';
  await ctx.data.setBroadcastsEnabled(cb.from.id, on);
  await answer(ctx, cb, on ? 'Рассылки снова включены' : 'Готово: рассылки организаторов больше не придут. Включить — в приложении, раздел «Профиль».', true);
  return true;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Кнопки приветствия капитану (в личке): «Тимлист группы» и выбор, куда присылать регистрацию.
 * Тимлист и так публичный (сайт, чат турнира); id группы — непредсказуемый UUID.
 */
async function handleWelcomeCallback(ctx: BotContext, cb: TgCallback): Promise<boolean> {
  const data = cb.data ?? '';
  if (data === 'dp:bot' || data === 'dp:chat') {
    const pref = data === 'dp:bot' ? 'bot' : 'chat';
    await ctx.data.setDeliveryPref(cb.from.id, pref);
    await answer(ctx, cb, pref === 'bot' ? 'Готово: регистрация и тимлист будут приходить сюда' : 'Готово: будем присылать ссылку на капчат турнира', true);
    return true;
  }
  if (!data.startsWith('tlv:')) return false;
  const groupId = data.slice(4);
  if (!UUID_RE.test(groupId) || !cb.message || cb.message.chat.type !== 'private') {
    await answer(ctx, cb, 'Кнопка устарела');
    return true;
  }
  const list = await ctx.data.teamlistData(groupId);
  await answer(ctx, cb);
  if (!list) {
    await replyTo(ctx, cb.message, null, 'Группа не найдена — возможно, её удалили.');
    return true;
  }
  await replyTo(ctx, cb.message, null, renderTeamlist({ ...list, updatedAt: new Date() }));
  return true;
}

export async function handleCallback(ctx: BotContext, cb: TgCallback): Promise<void> {
  if (await handleWelcomeCallback(ctx, cb)) return;
  if (await handleBroadcastCallback(ctx, cb)) return;
  if (await handleAdventCallback(ctx, cb)) return;
  if (await handleRegistrationCallback(ctx, cb)) return;
  if (await handleHomeCallback(ctx, cb)) return;
  if (await ctx.data.isLinked(cb.from.id) && (await handleProofTournamentCallback(ctx, cb))) return;
  if (await ctx.data.isLinked(cb.from.id) && (await handleAutoregCallback(ctx, cb))) return;
  if (await ctx.data.isLinked(cb.from.id) && (await handlePaymentsCallback(ctx, cb))) return;
  const payload = decodeCallback(cb.data);
  const message = cb.message;
  if (!payload || !message || (message.chat.type !== 'group' && message.chat.type !== 'supergroup')) {
    await answer(ctx, cb, 'Кнопка устарела');
    return;
  }
  const chatId = message.chat.id;
  const thread = threadOf(message);
  if (!(await ctx.data.isLinked(cb.from.id))) {
    await answer(ctx, cb, 'Сначала привяжите аккаунт: /link КОД в личных сообщениях бота', true);
    return;
  }
  if (!(await ctx.admins.isAdmin(chatId, cb.from.id))) {
    await answer(ctx, cb, 'Только администраторы чата', true);
    return;
  }

  const group = payload.action === 'tl_g' || payload.action === 'id_g' ? await ctx.data.groupTournament(payload.id) : null;
  const tournamentId = group ? group.tournament_id : payload.id;
  const action = payload.action.startsWith('tl') || payload.action === 'rp_t' ? 'telegram.publish' : 'lobby.edit';
  const access = await ctx.data.access(cb.from.id, tournamentId, action);
  if (!access.ok || ((payload.action === 'tl_g' || payload.action === 'id_g') && !group)) {
    await answer(ctx, cb, access.error === 'forbidden' ? 'Недостаточно прав в этом турнире' : 'Турнир или группа не найдены', true);
    return;
  }
  const title = (await ctx.data.tournamentTitle(tournamentId)) ?? 'Турнир';

  switch (payload.action) {
    case 'tl_t':
    case 'id_t': {
      const groups = await ctx.data.listGroups(tournamentId);
      if (groups.length === 0) {
        await answer(ctx, cb, 'В турнире пока нет групп', true);
        return;
      }
      const keyboard = groupsKeyboard(groups, payload.action === 'tl_t' ? 'tl_g' : 'id_g');
      if (payload.action === 'id_t') keyboard.push([{ text: 'Весь турнир (группа указывается на сайте)', callback_data: encodeCallback('id_a', tournamentId) }]);
      await answer(ctx, cb);
      await editPrompt(ctx, chatId, message.message_id, `${bold(title)}\nВыберите группу:`, keyboard);
      return;
    }
    case 'tl_g': {
      if (!group) return;
      if (access.subscription_active === false) {
        await answer(ctx, cb, 'Подписка организатора истекла — публикация недоступна', true);
        return;
      }
      const bindingId = await ctx.data.upsertBinding({
        chatId,
        threadId: thread,
        purpose: 'teamlist',
        tournamentId,
        groupId: group.id,
        label: thread ? `тема #${thread}` : 'общий чат',
        chatTitle: message.chat.title ?? null,
        userId: access.user_id ?? null,
        telegramId: cb.from.id,
      });
      await ctx.data.enqueue({
        kind: 'teamlist_publish',
        payload: { group_id: group.id, binding_id: bindingId },
        priority: 50,
        chatId,
        tournamentId,
        dedupeKey: `teamlist:${group.id}:${bindingId}`,
        jitter: false,
        maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
        jitterMaxMs: ctx.env.BOT_JITTER_MAX_MS,
      });
      await answer(ctx, cb, 'Публикую список');
      await editPrompt(
        ctx,
        chatId,
        message.message_id,
        `✅ Список ${bold(group.name)} (${escapeHtml(title)}) публикуется в этой теме. При изменении слотов бот обновит это же сообщение, если на сайте включено автообновление.`,
      );
      return;
    }
    case 'rp_t': {
      await ctx.data.upsertBinding({
        chatId,
        threadId: thread,
        purpose: 'results',
        tournamentId,
        groupId: null,
        label: thread ? `тема #${thread}` : 'общий чат',
        chatTitle: message.chat.title ?? null,
        userId: access.user_id ?? null,
        telegramId: cb.from.id,
      });
      await answer(ctx, cb, 'Тема привязана');
      await editPrompt(
        ctx,
        chatId,
        message.message_id,
        `✅ Итоги ${bold(title)} будут приходить в эту тему после публикации каждой игры. Включите «Автопост итогов» на сайте: турнир → Telegram.`,
      );
      return;
    }
    case 'id_g':
    case 'id_a': {
      await ctx.data.upsertBinding({
        chatId,
        threadId: thread,
        purpose: 'lobby',
        tournamentId,
        groupId: group ? group.id : null,
        label: thread ? `тема #${thread}` : 'общий чат',
        chatTitle: message.chat.title ?? null,
        userId: access.user_id ?? null,
        telegramId: cb.from.id,
      });
      await answer(ctx, cb, 'Тема привязана');
      await editPrompt(
        ctx,
        chatId,
        message.message_id,
        group
          ? `✅ Тема привязана для ID и паролей группы ${bold(group.name)} (${escapeHtml(title)}). Введите данные на сайте (страница группы → матч) или здесь: /id ROOM ПАРОЛЬ`
          : `✅ Тема привязана для ID и паролей турнира ${bold(title)}. Данные вводятся на сайте на странице группы.`,
      );
      return;
    }
  }
}
