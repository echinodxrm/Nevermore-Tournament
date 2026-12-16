import { z } from 'zod';
import { checkboxField, optionalText } from '@/lib/form-fields.schemas';

export const retryJobSchema = z.object({ jobId: z.coerce.number().int().positive() });

/** Область паузы: вся очередь, турнир или тип задачи (совпадает с проверкой bot_queue_controls_scope). */
export const queueControlSchema = z.object({
  scope: z.string().trim().regex(/^(global|(tournament|kind):[a-z0-9_-]{1,64})$/, 'Область: global, tournament:<id> или kind:<тип>'),
  paused: checkboxField,
  reason: optionalText(200),
});
