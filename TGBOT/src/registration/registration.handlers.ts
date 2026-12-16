import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgCallback } from '../telegram/telegram-update.schemas.ts';
import type { BotEnv } from '../config/env.schema.ts';
import { editPrompt } from '../updates/replies.service.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { publicSiteUrl } from '../render/home.renderer.ts';
import { declineConfirmKeyboard, decodeRegCallback, inviteKeyboard, inviteText, REG_ERRORS } from './registration.renderer.ts';

/**
 * Регистрация капитана в стадию по кнопкам приглашения (E.5). Права и окно проверяет RPC
 * register_stage_slot — та же, что вызывает Mini App. Сообщение перерисовывается на месте.
 */
export function miniAppLink(env: Pick<BotEnv, 'TELEGRAM_BOT_USERNAME' | 'TMA_SHORT_NAME'>, startParam: string): string {
  return `https://t.me/${env.TELEGRAM_BOT_USERNAME}/${env.TMA_SHORT_NAME}?startapp=${startParam}`;
}

/** Ссылка на Mini App только когда сайт опубликован по HTTPS: иначе приложение не откроется. */
export function miniAppLinkIfReady(env: Pick<BotEnv, 'TELEGRAM_BOT_USERNAME' | 'TMA_SHORT_NAME' | 'APP_BASE_URL'>, startParam: string): string | null {
  return publicSiteUrl(env.APP_BASE_URL) ? miniAppLink(env, startParam) : null;
}

async function answer(ctx: BotContext, cb: TgCallback, text?: string, alert = false): Promise<void> {
  await ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text: text.slice(0, 200), show_alert: alert } : {}) });
}

async function redraw(ctx: BotContext, cb: TgCallback, qid: string): Promise<void> {
  if (!cb.message) return;
  const view = await ctx.data.inviteView(qid, (id) => miniAppLinkIfReady(ctx.env, `reg_${id}`), publicSiteUrl(ctx.env.APP_BASE_URL));
  if (!view) return;
  await editPrompt(ctx, cb.message.chat.id, cb.message.message_id, inviteText(view), inviteKeyboard(view));
}

/** true — нажатие относилось к регистрации. */
export async function handleRegistrationCallback(ctx: BotContext, cb: TgCallback): Promise<boolean> {
  const action = decodeRegCallback(cb.data);
  if (!action) return false;
  if (!cb.message || cb.message.chat.type !== 'private') {
    await answer(ctx, cb, 'Регистрация — в личных сообщениях бота', true);
    return true;
  }
  if (action.type === 'refresh') {
    await answer(ctx, cb);
    await redraw(ctx, cb, action.qid);
    return true;
  }
  if (action.type === 'decline') {
    await answer(ctx, cb);
    await editPrompt(ctx, cb.message.chat.id, cb.message.message_id, 'Точно отказаться от участия в стадии? Слот освободится и перейдёт резерву.', declineConfirmKeyboard(action.qid));
    return true;
  }
  if (action.type === 'decline_yes') {
    const r = await ctx.data.declineStageSlot(action.qid, cb.from.id);
    await answer(ctx, cb, r.ok ? 'Отказ принят' : (REG_ERRORS[r.error ?? ''] ?? 'Не получилось'), !r.ok);
    await redraw(ctx, cb, action.qid);
    return true;
  }
  const view = await ctx.data.inviteView(action.qid, () => null);
  const group = view?.groups[action.index];
  if (!view || !group) {
    await answer(ctx, cb, 'Группа не найдена — нажмите «Обновить»', true);
    return true;
  }
  const r = await ctx.data.registerStageSlot(action.qid, group.id, cb.from.id);
  await answer(ctx, cb, r.ok ? `✅ Слот закреплён: ${group.name}` : (REG_ERRORS[r.error ?? ''] ?? 'Не получилось'), !r.ok);
  await redraw(ctx, cb, action.qid);
  return true;
}

/** Раз в минуту: открытые окна → приглашения, дедлайны → «не явилась» и резерв. */
export function startRegistrationProcessor(ctx: BotContext, signal: AbortSignal, sleep: (ms: number, s: AbortSignal) => Promise<void>): Promise<void> {
  return (async () => {
    while (!signal.aborted) {
      try {
        const r = await ctx.data.processRegistrationWindows();
        if (r.invites || r.expired || r.promoted) logger.info('registration.processed', r);
      } catch (error) {
        logger.error('registration.process_failed', { error });
      }
      await sleep(60_000, signal);
    }
  })();
}
