import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgCallback, TgMessage } from '../telegram/telegram-update.schemas.ts';
import { REPLY_PRIORITY, editPrompt, replyTo } from '../updates/replies.service.ts';
import { ADVENT_ERRORS, adventKeyboard, adventText, decodeAdventCallback, parseAdventView } from '../render/advent.renderer.ts';
import { hashLoginNonce, loginNonceFromStart } from '../security/tg-login.crypto.ts';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * Адвент и вход на сайт в личных сообщениях бота. Все правила (окно дня, один человек —
 * один ящик, особые дни, промокоды) — в RPC advent_open_day; здесь только подписка на каналы,
 * которую база проверить не может.
 */
export async function showAdvent(ctx: BotContext, m: TgMessage): Promise<void> {
  if (!m.from) return;
  const view = parseAdventView(await ctx.data.adventState(m.from.id));
  if (!view) {
    await replyTo(ctx, m, null, 'Адвент сейчас не проводится. Следите за анонсами!');
    return;
  }
  await replyTo(ctx, m, null, adventText(view, ctx.env.APP_BASE_URL), adventKeyboard(view));
}

/** /start login_<nonce>: подтвердить вход на сайт. Возвращает true, если это был вход. */
export async function handleLoginStart(ctx: BotContext, m: TgMessage, arg: string | undefined): Promise<boolean> {
  const nonce = loginNonceFromStart(arg);
  if (!nonce || !m.from) return false;
  const result = await ctx.data.confirmLogin(hashLoginNonce(nonce), m.from.id);
  const text: Record<string, string> = {
    confirmed: '✅ Вход на сайт подтверждён. Вернитесь в браузер — страница обновится сама.',
    already: '✅ Вход уже подтверждён. Вернитесь в браузер.',
    expired: 'Ссылка для входа устарела. Нажмите «Войти через Telegram» на сайте ещё раз.',
    not_found: 'Ссылка для входа не найдена. Нажмите «Войти через Telegram» на сайте ещё раз.',
  };
  await replyTo(ctx, m, null, text[result] ?? text.not_found ?? '');
  logger.info('login.confirm', { result });
  return true;
}

async function answer(ctx: BotContext, cb: TgCallback, text?: string, alert = false): Promise<void> {
  await ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text: text.slice(0, 200), show_alert: alert } : {}) });
}

async function redraw(ctx: BotContext, cb: TgCallback): Promise<void> {
  if (!cb.message) return;
  const view = parseAdventView(await ctx.data.adventState(cb.from.id));
  if (!view) return;
  await editPrompt(ctx, cb.message.chat.id, cb.message.message_id, adventText(view, ctx.env.APP_BASE_URL), adventKeyboard(view));
}

/** true — нажатие относилось к адвенту и обработано. */
export async function handleAdventCallback(ctx: BotContext, cb: TgCallback): Promise<boolean> {
  const action = decodeAdventCallback(cb.data);
  if (!action) return false;
  if (!cb.message || cb.message.chat.type !== 'private') {
    await answer(ctx, cb, 'Адвент открывается в личных сообщениях бота', true);
    return true;
  }
  const userId = cb.from.id;
  if (action.type === 'grid') {
    await answer(ctx, cb);
    await redraw(ctx, cb);
    return true;
  }
  if (action.type === 'notify') {
    await ctx.data.adventNotify(userId, action.on);
    await answer(ctx, cb, action.on ? 'Буду напоминать о новом дне' : 'Напоминания выключены');
    await redraw(ctx, cb);
    return true;
  }

  const view = parseAdventView(await ctx.data.adventState(userId));
  if (!view) {
    await answer(ctx, cb, ADVENT_ERRORS.no_season, true);
    return true;
  }
  let subscribed = true;
  for (const chat of view.requiredChats) {
    const r = await ctx.membership.check(chat.chat_id, userId);
    if (r.error) {
      await answer(ctx, cb, ADVENT_ERRORS.check_unavailable, true);
      return true;
    }
    if (!r.member) subscribed = false;
  }
  const res = await ctx.data.adventOpen(userId, action.day, subscribed);
  if (res.ok !== true) {
    const error = String(res.error ?? '');
    await answer(ctx, cb, ADVENT_ERRORS[error] ?? 'Не получилось', true);
    return true;
  }
  await answer(ctx, cb, `🎁 День ${action.day} открыт!`);
  await ctx.data.enqueue({
    kind: 'advent_reward',
    payload: { chat_id: userId, open_id: String(res.open_id) },
    priority: REPLY_PRIORITY,
    chatId: userId,
    recipient: userId,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: 0,
  });
  await redraw(ctx, cb);
  return true;
}
