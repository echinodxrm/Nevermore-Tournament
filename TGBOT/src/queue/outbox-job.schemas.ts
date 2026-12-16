import { z } from 'zod';

/**
 * Payload задач очереди (6.13 з): проверяется zod при взятии. Секретов нет — пароль лобби
 * читается из lobby_credentials в момент отправки; текст постов собирается из БД.
 */
const chatId = z.number().int().refine((v) => v !== 0, 'chat_id');
const button = z.union([
  z.object({ text: z.string().min(1).max(64), callback_data: z.string().min(1).max(64) }).strict(),
  // Ссылки — только https: Telegram отклоняет http/localhost, а чужие схемы (tg://, javascript:) не нужны
  z.object({ text: z.string().min(1).max(64), url: z.string().max(512).regex(/^https:\/\/[^\s]+$/) }).strict(),
]);
const keyboard = z
  .array(z.array(button).min(1).max(8))
  .max(20)
  .optional();

export const JOB_PAYLOAD_SCHEMAS = {
  send_text: z.object({
    chat_id: chatId,
    thread_id: z.number().int().positive().nullable().optional(),
    text: z.string().min(1).max(4096),
    reply_to_message_id: z.number().int().positive().optional(),
    keyboard,
  }),
  edit_text: z.object({ chat_id: chatId, message_id: z.number().int().positive(), text: z.string().min(1).max(4096), keyboard }),
  delete_message: z.object({ chat_id: chatId, message_id: z.number().int().positive() }),
  teamlist_publish: z.object({ group_id: z.string().uuid(), binding_id: z.string().uuid() }),
  teamlist_delete: z.object({ group_id: z.string().uuid(), binding_id: z.string().uuid() }),
  lobby_publish: z.object({ match_id: z.string().uuid(), binding_id: z.string().uuid() }),
  lobby_delete: z.object({ match_id: z.string().uuid(), binding_id: z.string().uuid() }),
  // Адвент: награда (текст собирается при отправке — промокод не лежит в очереди) и напоминание
  advent_reward: z.object({ chat_id: z.number().int().positive(), open_id: z.string().uuid() }),
  advent_daily: z.object({ chat_id: z.number().int().positive(), day: z.number().int().min(1).max(31) }),
  // Приглашение на регистрацию в стадию (кнопки групп собираются при отправке)
  stage_invite: z.object({ chat_id: z.number().int().positive(), qualification_id: z.string().uuid() }),
  // «Вы зарегистрированы» капитану (ставит триггер БД при занятии слота; данные собираются при отправке)
  reg_welcome: z.object({ slot_id: z.string().uuid(), chat_id: z.number().int().positive() }),
  // ID и пароль капитану в личку (пароль читается при отправке)
  lobby_dm: z.object({ match_id: z.string().uuid(), chat_id: z.number().int().positive() }),
  // Картинка итогов: PNG лежит в приватном хранилище, бот отдаёт Telegram временную ссылку
  send_photo: z.object({
    chat_id: chatId,
    thread_id: z.number().int().positive().nullable().optional(),
    storage_path: z.string().regex(/^renders\/[0-9a-f-]{36}\.png$/),
    caption: z.string().max(1024).optional(),
  }),
} as const;

export type JobKind = keyof typeof JOB_PAYLOAD_SCHEMAS;
export type JobPayload<K extends JobKind> = z.infer<(typeof JOB_PAYLOAD_SCHEMAS)[K]>;

export type ParsedJob =
  | { kind: 'send_text'; payload: JobPayload<'send_text'> }
  | { kind: 'edit_text'; payload: JobPayload<'edit_text'> }
  | { kind: 'delete_message'; payload: JobPayload<'delete_message'> }
  | { kind: 'teamlist_publish'; payload: JobPayload<'teamlist_publish'> }
  | { kind: 'teamlist_delete'; payload: JobPayload<'teamlist_delete'> }
  | { kind: 'lobby_publish'; payload: JobPayload<'lobby_publish'> }
  | { kind: 'lobby_delete'; payload: JobPayload<'lobby_delete'> }
  | { kind: 'advent_reward'; payload: JobPayload<'advent_reward'> }
  | { kind: 'advent_daily'; payload: JobPayload<'advent_daily'> }
  | { kind: 'send_photo'; payload: JobPayload<'send_photo'> }
  | { kind: 'lobby_dm'; payload: JobPayload<'lobby_dm'> }
  | { kind: 'reg_welcome'; payload: JobPayload<'reg_welcome'> }
  | { kind: 'stage_invite'; payload: JobPayload<'stage_invite'> };

export function parseJob(kind: string, payload: unknown): ParsedJob | null {
  if (!(kind in JOB_PAYLOAD_SCHEMAS)) return null;
  const schema = JOB_PAYLOAD_SCHEMAS[kind as JobKind];
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return null;
  return { kind, payload: parsed.data } as ParsedJob;
}

/** Строка bot_outbox, как её возвращает claim_outbox_jobs. */
export type OutboxRow = {
  id: number;
  kind: string;
  priority: number;
  payload: unknown;
  chat_id: number | null;
  tournament_id: string | null;
  recipient_telegram_id: number | null;
  attempts: number;
  max_attempts: number;
  uncertain_attempts: number;
};
