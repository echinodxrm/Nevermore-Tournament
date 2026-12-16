import { z } from 'zod';
import { intField, uuidField } from '@/lib/form-fields.schemas';

const startTime = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Время в формате 18:00');

export const scheduleTemplateFieldsSchema = z
  .object({
    name: z.string().trim().min(1, 'Укажите название').max(40, 'До 40 символов'),
    startTime,
    gamesCount: intField(1, 30, 'Игр'),
    gameMinutes: intField(5, 240, 'Длительность игры'),
    breakMinutes: intField(0, 120, 'Перерыв'),
  })
  .refine((v) => v.gameMinutes + v.breakMinutes <= 240, { message: 'Игра с перерывом — не дольше 240 минут', path: ['breakMinutes'] });

export const scheduleTemplateUpdateSchema = z.intersection(scheduleTemplateFieldsSchema, z.object({ templateId: uuidField }));
export const scheduleTemplateRefSchema = z.object({ templateId: uuidField });

/** Поле «Расписание» в формах групп: пусто — вручную, `tpl:<id>` — шаблон, `pair:<id>` — пара «вечер + ночь». */
export const scheduleChoiceField = z
  .string()
  .trim()
  .max(80)
  .regex(/^$|^(tpl:[a-z0-9-]{3,40}|pair:[a-z]{2,20})$/, 'Неизвестный шаблон')
  .optional()
  .transform((v) => (v ? v : null));

export const dateField = z
  .string()
  .trim()
  .regex(/^$|^\d{4}-\d{2}-\d{2}$/, 'Неверная дата')
  .optional()
  .transform((v) => (v ? v : null));
