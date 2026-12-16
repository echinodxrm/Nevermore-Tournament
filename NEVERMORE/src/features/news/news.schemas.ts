import { z } from 'zod';
import { checkboxField, uuidField } from '@/lib/form-fields.schemas';

export const newsFieldsSchema = z.object({
  title: z.string().trim().min(3, 'Заголовок — от 3 символов').max(140, 'Заголовок — до 140 символов'),
  lead: z.string().trim().max(300, 'Подводка — до 300 символов').default(''),
  body: z
    .string()
    .max(20000, 'Текст — до 20 000 символов')
    .default('')
    .transform((v) => v.replace(/\r\n?/g, '\n')),
  tournamentId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(uuidField.nullable()),
});

export const newsCreateSchema = newsFieldsSchema;
export const newsUpdateSchema = newsFieldsSchema.extend({ newsId: uuidField });
export const newsRefSchema = z.object({ newsId: uuidField });
export const newsPublishSchema = z.object({ newsId: uuidField, publish: z.enum(['1', '0']) });
export const newsPinSchema = z.object({ newsId: uuidField, pinned: checkboxField });
