import { z } from 'zod';
import { newPasswordSchema, usernameSchema } from '@/features/auth/auth.schemas';

export const MANAGEABLE_ROLES = ['organizer', 'judge', 'manager', 'assistant'] as const;

export const createAccountSchema = z.object({
  username: usernameSchema,
  password: newPasswordSchema,
  role: z.enum(MANAGEABLE_ROLES, { errorMap: () => ({ message: 'Выберите роль' }) }),
  displayName: z
    .string()
    .trim()
    .max(64, 'До 64 символов')
    .optional()
    .transform((v) => (v ? v : null)),
  subscriptionDays: z.coerce.number().int().min(0, 'Не меньше 0').max(3650, 'Не больше 3650').default(30),
});

export const userIdSchema = z.object({ userId: z.string().uuid() });

export const setActiveSchema = userIdSchema.extend({ active: z.enum(['true', 'false']).transform((v) => v === 'true') });

export const setSubscriptionSchema = userIdSchema.extend({
  mode: z.enum(['extend', 'set', 'clear']),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате ГГГГ-ММ-ДД')
    .optional(),
});

export const resetPasswordSchema = userIdSchema.extend({ password: newPasswordSchema });

export const setOcrLimitSchema = userIdSchema.extend({ limit: z.coerce.number().int('Целое число').min(0, 'От 0').max(100000, 'До 100000') });
