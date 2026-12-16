import type { BotContext, Keyboard } from './bot-context.types.ts';

/**
 * Ответы бота тоже идут через очередь (6.13): приоритет 90 — выше обычных рассылок, ниже
 * критичных ID/пароля; без склейки и без сдвига по времени.
 */
export const REPLY_PRIORITY = 90;

export async function replyTo(
  ctx: BotContext,
  message: { chat: { id: number }; message_id: number },
  threadId: number | null,
  html: string,
  keyboard?: Keyboard,
): Promise<void> {
  await ctx.data.enqueue({
    kind: 'send_text',
    payload: { chat_id: message.chat.id, thread_id: threadId, text: html, reply_to_message_id: message.message_id, ...(keyboard ? { keyboard } : {}) },
    priority: REPLY_PRIORITY,
    chatId: message.chat.id,
    recipient: message.chat.id > 0 ? message.chat.id : null,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: 0,
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
}

export async function editPrompt(ctx: BotContext, chatId: number, messageId: number, html: string, keyboard?: Keyboard): Promise<void> {
  await ctx.data.enqueue({
    kind: 'edit_text',
    payload: { chat_id: chatId, message_id: messageId, text: html, ...(keyboard ? { keyboard } : {}) },
    priority: REPLY_PRIORITY,
    chatId,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: 0,
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
}

export async function deleteUserMessage(ctx: BotContext, chatId: number, messageId: number): Promise<void> {
  await ctx.data.enqueue({
    kind: 'delete_message',
    payload: { chat_id: chatId, message_id: messageId },
    priority: 100,
    chatId,
    maxAttempts: 3,
    jitterMaxMs: 0,
  });
}
