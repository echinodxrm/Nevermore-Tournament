'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { formToObject, runAction, zodFieldErrors } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import {
  changeOwnPassword,
  login,
  logout,
  revokeOtherSessions,
  revokeSession,
} from '@/features/auth/auth.service';
import { requirePermission } from '@/features/auth/auth.guards';
import { changePasswordSchema, loginSchema, safeNextPath } from '@/features/auth/auth.schemas';

export async function loginAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let target = '/panel';
  const result = await runAction<undefined>('auth.login', async () => {
    assertSameOrigin();
    const parsed = loginSchema.safeParse(formToObject(form, ['username', 'password', 'next']));
    if (!parsed.success) return { ok: false, error: 'Заполните логин и пароль', fieldErrors: zodFieldErrors(parsed.error) };
    const outcome = await login(parsed.data.username, parsed.data.password, getRequestMeta());
    if (!outcome.ok) {
      if (outcome.reason === 'locked') {
        const minutes = Math.max(1, Math.ceil((outcome.retryAfterSeconds ?? 60) / 60));
        return { ok: false, error: `Слишком много попыток. Повторите через ${minutes} мин.` };
      }
      if (outcome.reason === 'inactive') return { ok: false, error: 'Аккаунт отключён. Обратитесь к владельцу платформы' };
      return { ok: false, error: 'Неверный логин или пароль' };
    }
    target = safeNextPath(parsed.data.next);
    return { ok: true };
  });
  if (result.ok) redirect(target);
  return result;
}

export async function logoutAction(): Promise<void> {
  assertSameOrigin();
  await logout(getRequestMeta());
  redirect('/login');
}

export async function changePasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('auth.change_password', async () => {
    assertSameOrigin();
    const user = await requirePermission('profile.manage');
    const parsed = changePasswordSchema.safeParse(formToObject(form, ['currentPassword', 'newPassword', 'confirmPassword']));
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    await changeOwnPassword(user, parsed.data.currentPassword, parsed.data.newPassword, getRequestMeta());
    revalidatePath('/panel/profile');
    return { ok: true, message: 'Пароль изменён. Остальные устройства разлогинены' };
  });
}

const sessionIdSchema = z.object({ sessionId: z.string().uuid() });

export async function revokeSessionAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('auth.revoke_session', async () => {
    assertSameOrigin();
    const user = await requirePermission('profile.manage');
    const parsed = sessionIdSchema.safeParse(formToObject(form, ['sessionId']));
    if (!parsed.success) return { ok: false, error: 'Сессия не найдена' };
    if (parsed.data.sessionId === user.sessionId) return { ok: false, error: 'Текущую сессию завершает кнопка «Выйти»' };
    await revokeSession(user, parsed.data.sessionId, getRequestMeta());
    revalidatePath('/panel/profile');
    return { ok: true, message: 'Сессия завершена' };
  });
}

export async function revokeOtherSessionsAction(_prev: ActionResult | null, _form: FormData): Promise<ActionResult> {
  return runAction('auth.revoke_others', async () => {
    assertSameOrigin();
    const user = await requirePermission('profile.manage');
    const count = await revokeOtherSessions(user, getRequestMeta());
    revalidatePath('/panel/profile');
    return { ok: true, message: count > 0 ? `Завершено сессий: ${count}` : 'Других активных сессий нет' };
  });
}
