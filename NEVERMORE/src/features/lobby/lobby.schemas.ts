import { z } from 'zod';
import { checkboxField, uuidField } from '@/lib/form-fields.schemas';

/** Те же ограничения, что и в базе (lobby_credentials_*), и в команде бота /id. */
export const lobbySaveSchema = z.object({
  tournamentId: uuidField,
  groupId: uuidField,
  matchId: uuidField,
  roomId: z.string().trim().regex(/^[0-9A-Za-z_-]{3,32}$/, 'ID: 3–32 символа, латиница, цифры, _ и -'),
  password: z
    .string()
    .trim()
    .max(32, 'Пароль: до 32 символов')
    .optional()
    .transform((v) => (v ? v : null)),
  autoDeleteMinutes: z
    .union([z.coerce.number().int().min(1, 'Автоудаление: от 1 минуты').max(240, 'Автоудаление: до 240 минут'), z.literal(''), z.undefined()])
    .transform((v) => (typeof v === 'number' ? v : null)),
  publish: checkboxField,
  dmCaptains: checkboxField,
});

export const lobbyClearSchema = z.object({ tournamentId: uuidField, groupId: uuidField, matchId: uuidField });
