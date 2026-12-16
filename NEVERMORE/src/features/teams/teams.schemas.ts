import { z } from 'zod';
import { checkboxField, optionalText, uuidField } from '@/lib/form-fields.schemas';

/** @username капитана: принимаем с «@» или без, храним без. */
const telegramUsername = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v.replace(/^@/, '') : null))
  .refine((v) => v === null || /^[A-Za-z0-9_]{4,32}$/.test(v), 'Формат @username: 4–32 символа, латиница, цифры и _');

/** Числовой Telegram ID (необязательный: бот узнает его сам, когда капитан нажмёт /start). */
const telegramId = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^[1-9]\d{4,14}$/.test(v), 'Telegram ID — только цифры')
  .transform((v) => (v === null ? null : Number(v)));

export const teamFieldsSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название').max(48, 'До 48 символов'),
  tag: z
    .string()
    .trim()
    .min(1, 'Укажите тег')
    .max(12, 'До 12 символов')
    .refine((v) => !/[[\]<>]/.test(v), 'Без скобок и угловых скобок'),
  aliases: z.string().max(2000, 'Слишком длинный список').default(''),
  note: optionalText(1000),
  confirmNew: checkboxField,
});

export const teamCreateSchema = teamFieldsSchema;
export const teamUpdateSchema = teamFieldsSchema.extend({ teamId: uuidField });

export const teamCaptainsSchema = z.object({
  teamId: uuidField,
  primaryUsername: telegramUsername,
  primaryTelegramId: telegramId,
  extraUsername: telegramUsername,
  extraTelegramId: telegramId,
});

export const teamRefSchema = z.object({ teamId: uuidField });

export const teamListQuerySchema = z.object({
  q: z.string().trim().max(48).optional().default(''),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
});

/** Быстрое создание прямо из слота («Вписать» → «Новая команда»). */
export const quickTeamSchema = z.object({
  tournamentId: uuidField,
  groupId: uuidField,
  name: z.string().trim().min(1, 'Укажите название').max(48, 'До 48 символов'),
  tag: z
    .string()
    .trim()
    .min(1, 'Укажите тег')
    .max(12, 'До 12 символов')
    .refine((v) => !/[[\]<>]/.test(v), 'Без скобок'),
  slotNumber: z.coerce.number().int().min(1).max(200).optional(),
});
