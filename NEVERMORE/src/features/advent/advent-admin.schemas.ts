import { z } from 'zod';
import { checkboxField, intField, optionalText, uuidField } from '@/lib/form-fields.schemas';
export { parseCodes, parseRequiredChats } from '@/features/advent/advent.types';

export const seasonSchema = z.object({
  year: intField(2024, 2100, 'Год'),
  title: z.string().trim().min(1, 'Название обязательно').max(80),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата старта'),
  daysCount: intField(1, 31, 'Дней'),
  catchUpDays: intField(0, 31, 'Догоняющих дней'),
  fatWindowDays: intField(1, 60, 'Окно матча'),
  drawWinnersCount: intField(1, 100, 'Победителей'),
  isEnabled: checkboxField,
  requiredChats: z.string().max(2000).optional().transform((v) => v ?? ''),
});

const optionalUuid = z
  .union([uuidField, z.literal(''), z.undefined()])
  .transform((v) => (v ? v : null));

export const daySchema = z.object({
  seasonId: uuidField,
  dayNumber: intField(1, 31, 'День'),
  title: optionalText(60),
  description: optionalText(300),
  points: intField(0, 100000, 'Очки'),
  tickets: intField(0, 1000, 'Билеты'),
  badgeId: optionalUuid,
  promoPoolId: optionalUuid,
  isFat: checkboxField,
});

export const fillSchema = z.object({ seasonId: uuidField, points: intField(0, 100000, 'Очки'), tickets: intField(0, 1000, 'Билеты') });
export const badgeSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,40}$/, 'Код: латиница, цифры, _ и -'),
  title: z.string().trim().min(1).max(60),
  emoji: z.string().trim().min(1).max(16),
});
export const idSchema = z.object({ id: uuidField });
export const poolSchema = z.object({ seasonId: uuidField, title: z.string().trim().min(1).max(60) });
export const codesSchema = z.object({ poolId: uuidField, codes: z.string().max(200_000) });

