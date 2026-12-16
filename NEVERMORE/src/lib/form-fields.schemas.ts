import { z } from 'zod';

/** Общие поля форм панели (SEC-8: всё, что приходит из формы, проходит через zod). */

export const uuidField = z.string().uuid('Неверный идентификатор');

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `До ${max} символов`)
    .optional()
    .transform((v) => (v ? v : null));

/** Чекбокс формы: «on» — включён, отсутствие поля — выключен. */
export const checkboxField = z
  .union([z.literal('on'), z.literal('true'), z.literal('false'), z.literal('')])
  .optional()
  .transform((v) => v === 'on' || v === 'true');

/** Дата и время из <input type="datetime-local"> трактуются как МСК (UTC+3, без перехода на летнее время). */
export const mskDateTime = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Неверная дата' });
      return z.NEVER;
    }
    const d = new Date(`${v}:00+03:00`);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Неверная дата' });
      return z.NEVER;
    }
    return d.toISOString();
  });

/** Необязательное целое: пустое поле → null. */
export const optionalIntField = (min: number, max: number, label: string) =>
  z
    .union([z.literal(''), z.coerce.number({ invalid_type_error: `${label}: нужно число` }).int(`${label}: целое число`).min(min, `${label}: не меньше ${min}`).max(max, `${label}: не больше ${max}`)])
    .optional()
    .transform((v) => (v === '' || v === undefined ? null : v));

export const intField = (min: number, max: number, label: string) =>
  z.coerce.number({ invalid_type_error: `${label}: нужно число` }).int(`${label}: целое число`).min(min, `${label}: не меньше ${min}`).max(max, `${label}: не больше ${max}`);

