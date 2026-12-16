import { z } from 'zod';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/lib/security/password.crypto';

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.-]{3,32}$/, 'Логин: 3–32 символа, латиница, цифры, «_», «.», «-»');

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Пароль — минимум ${PASSWORD_MIN_LENGTH} символов`)
  .max(PASSWORD_MAX_LENGTH, `Пароль — максимум ${PASSWORD_MAX_LENGTH} символов`);

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Введите логин').max(64),
  password: z.string().min(1, 'Введите пароль').max(PASSWORD_MAX_LENGTH * 4),
  next: z.string().max(200).optional(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Введите текущий пароль').max(PASSWORD_MAX_LENGTH * 4),
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'Пароли не совпадают' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Новый пароль совпадает с текущим' });

/** Разрешаем редирект после входа только на внутренние пути панели (защита от open redirect). */
export function safeNextPath(value: string | undefined | null): string {
  if (!value) return '/panel';
  if (!/^\/panel(\/[A-Za-z0-9/_-]*)?$/.test(value)) return '/panel';
  return value;
}
