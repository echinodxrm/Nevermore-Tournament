import { z } from 'zod';
import { checkboxField, uuidField } from '@/lib/form-fields.schemas';

export const bindingRefSchema = z.object({ tournamentId: uuidField, bindingId: uuidField });
export const groupRefSchema = z.object({ tournamentId: uuidField, groupId: uuidField });
export const autoupdateSchema = groupRefSchema.extend({ autoupdate: checkboxField });

/** Автопост итогов: пустой шаблон — текстом, без картинки. */
export const autopostSchema = z.object({
  tournamentId: uuidField,
  enabled: checkboxField,
  // uuid шаблона, 'ai' — картинку рисует Claude Haiku, '' — без картинки
  templateId: z
    .union([uuidField, z.literal(''), z.literal('ai')])
    .optional()
    .transform((v) => (v ? v : null)),
  streakTop: z.coerce.number().int('Целое число').min(1, 'От 1').max(10, 'До 10').default(3),
});
