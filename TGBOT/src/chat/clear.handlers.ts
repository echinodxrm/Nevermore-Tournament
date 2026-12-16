import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgMessage } from '../telegram/telegram-update.schemas.ts';
import { threadOf } from '../telegram/telegram-update.schemas.ts';
import { code } from '../telegram/telegram-html.helpers.ts';
import { replyTo } from '../updates/replies.service.ts';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * /clear — быстрая очистка темы (капчат, общий чат) после турнира:
 *   /clear 30            — удалить 30 последних сообщений в этой теме
 *   /clear ответом       — удалить всё после сообщения, на которое ответили (например, после правил)
 * Telegram даёт ботам удалять только сообщения младше 48 часов и только те, что бот видел
 * (у бота должен быть выключен privacy mode). Другие темы чата не затрагиваются.
 */
const MAX_COUNT = 500;
const BATCH = 100;

export function parseClearCount(arg: string | undefined): number | null {
  if (arg === undefined) return 30;
  const n = Number(arg);
  return Number.isInteger(n) && n >= 1 && n <= MAX_COUNT ? n : null;
}

export async function handleClearCommand(ctx: BotContext, m: TgMessage, args: string[], denied: string | null): Promise<void> {
  const thread = threadOf(m);
  if (denied) return replyTo(ctx, m, thread, denied);
  const reply = m.reply_to_message?.message_id;
  // Сообщение в теме форума «отвечает» на служебное сообщение создания темы — это не ответ
  const anchor = reply && !m.reply_to_message?.forum_topic_created ? reply : undefined;
  const count = parseClearCount(args[0]);
  if (!anchor && count === null) {
    return replyTo(ctx, m, thread, `Формат: ${code('/clear 30')} — последние 30 сообщений (до ${MAX_COUNT}), или ${code('/clear')} ответом на сообщение — всё, что после него.`);
  }
  const ids = ctx.messages.pick(m.chat.id, thread, anchor ? { afterId: anchor } : { count: (count as number) + 1 });
  if (!ids.includes(m.message_id)) ids.unshift(m.message_id);
  if (ids.length <= 1) {
    await deleteBatch(ctx, m.chat.id, [m.message_id]);
    return replyTo(
      ctx,
      m,
      thread,
      'Нечего удалять: я помню только сообщения за последние 48 часов, отправленные после моего запуска. Если чужие сообщения не видны — выключите мне privacy mode в @BotFather (/setprivacy → Disable).',
    );
  }
  let deleted = 0;
  for (let i = 0; i < ids.length; i += BATCH) deleted += await deleteBatch(ctx, m.chat.id, ids.slice(i, i + BATCH));
  ctx.messages.forget(m.chat.id, thread, ids);
  logger.info('chat.cleared', { count: deleted });
  if (m.from) {
    await ctx.data.audit({ actorUserId: null, telegramId: m.from.id, action: 'chat.clear', objectType: 'tg_chat', objectId: null, after: { chat_id: m.chat.id, thread_id: thread, count: deleted } });
  }
}

async function deleteBatch(ctx: BotContext, chatId: number, ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const res = await ctx.api.call<boolean>('deleteMessages', { chat_id: chatId, message_ids: ids });
  if (!res.ok) {
    logger.warn('chat.clear_failed', { kind: res.failure.kind });
    return 0;
  }
  return ids.length;
}
