import { z } from 'zod';

/**
 * SEC-8: входящие обновления Telegram проверяются zod. Описана только нужная боту часть;
 * лишние поля отбрасываются, неизвестные типы обновлений игнорируются.
 */
export const tgUserSchema = z.object({
  id: z.number().int().positive(),
  is_bot: z.boolean(),
  first_name: z.string().max(256).optional(),
  username: z.string().max(64).optional(),
});

export const tgChatSchema = z.object({
  id: z.number().int(),
  type: z.enum(['private', 'group', 'supergroup', 'channel']),
  title: z.string().max(256).optional(),
  is_forum: z.boolean().optional(),
});

export const tgMessageSchema = z.object({
  message_id: z.number().int().positive(),
  message_thread_id: z.number().int().positive().optional(),
  is_topic_message: z.boolean().optional(),
  from: tgUserSchema.optional(),
  chat: tgChatSchema,
  date: z.number().int(),
  text: z.string().max(4096).optional(),
  // Чек оплаты слота: фото с подписью
  caption: z.string().max(1024).optional(),
  photo: z.array(z.object({ file_id: z.string().max(256), width: z.number().int().optional(), height: z.number().int().optional() })).max(10).optional(),
  // Упоминания без @username (text_mention) несут ID пользователя — нужны для /proof
  entities: z
    .array(
      z.object({
        type: z.string().max(32),
        offset: z.number().int().min(0),
        length: z.number().int().min(0),
        user: tgUserSchema.optional(),
        // Шаблоны сообщений: ссылки и премиум-эмодзи организатора
        url: z.string().max(1024).optional(),
        custom_emoji_id: z.string().max(40).optional(),
      }),
    )
    .max(100)
    .optional(),
  // Служебные сообщения тем форума: из них бот узнаёт названия тем
  forum_topic_created: z.object({ name: z.string().max(128) }).optional(),
  forum_topic_edited: z.object({ name: z.string().max(128).optional() }).optional(),
  forum_topic_closed: z.object({}).passthrough().optional(),
  forum_topic_reopened: z.object({}).passthrough().optional(),
  migrate_to_chat_id: z.number().int().optional(),
  reply_to_message: z
    .object({
      message_id: z.number().int().positive().optional(),
      forum_topic_created: z.object({ name: z.string().max(128) }).optional(),
    })
    .passthrough()
    .optional(),
});

export const tgCallbackSchema = z.object({
  id: z.string().min(1).max(128),
  from: tgUserSchema,
  data: z.string().max(64).optional(),
  message: z
    .object({
      message_id: z.number().int().positive(),
      message_thread_id: z.number().int().positive().optional(),
      is_topic_message: z.boolean().optional(),
      chat: tgChatSchema,
    })
    .optional(),
});

export const tgChatMemberUpdatedSchema = z.object({
  chat: tgChatSchema,
  from: tgUserSchema,
  new_chat_member: z.object({ status: z.string().max(32), user: tgUserSchema }),
});

export const tgUpdateSchema = z.object({
  update_id: z.number().int(),
  message: tgMessageSchema.optional(),
  callback_query: tgCallbackSchema.optional(),
  my_chat_member: tgChatMemberUpdatedSchema.optional(),
  // Подписки на каналы и вступления в чаты: так бот узнаёт ID игроков без «Старт»
  chat_member: tgChatMemberUpdatedSchema.optional(),
});

export type TgUser = z.infer<typeof tgUserSchema>;
export type TgChat = z.infer<typeof tgChatSchema>;
export type TgMessage = z.infer<typeof tgMessageSchema>;
export type TgCallback = z.infer<typeof tgCallbackSchema>;
export type TgUpdate = z.infer<typeof tgUpdateSchema>;

/** Тема сообщения: только для форумов и только если сообщение действительно в теме. */
export function threadOf(message: { message_thread_id?: number; is_topic_message?: boolean; chat: TgChat }): number | null {
  if (!message.chat.is_forum || !message.is_topic_message || !message.message_thread_id) return null;
  return message.message_thread_id;
}
