'use server';

import { revalidatePath } from 'next/cache';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { formToObject, runAction, zodFieldErrors } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requirePermission } from '@/features/auth/auth.guards';
import {
  createAccountSchema,
  resetPasswordSchema,
  setActiveSchema,
  setOcrLimitSchema,
  setSubscriptionSchema,
} from '@/features/accounts/accounts.schemas';
import { createAccount, resetAccountPassword, setAccountActive, setOcrLimit, setSubscription } from '@/features/accounts/accounts.service';

const PATH = '/panel/accounts';

export async function createAccountAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('accounts.create', async () => {
    assertSameOrigin();
    const actor = await requirePermission('accounts.manage');
    const parsed = createAccountSchema.safeParse(formToObject(form, ['username', 'password', 'role', 'displayName', 'subscriptionDays']));
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    await createAccount(actor, parsed.data, getRequestMeta());
    revalidatePath(PATH);
    return { ok: true, message: `Аккаунт ${parsed.data.username} создан. Передайте пароль лично, не в общий чат` };
  });
}

export async function setAccountActiveAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('accounts.set_active', async () => {
    assertSameOrigin();
    const actor = await requirePermission('accounts.manage');
    const parsed = setActiveSchema.safeParse(formToObject(form, ['userId', 'active']));
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    await setAccountActive(actor, parsed.data.userId, parsed.data.active, getRequestMeta());
    revalidatePath(PATH);
    return { ok: true, message: parsed.data.active ? 'Аккаунт включён' : 'Аккаунт отключён, все его сессии завершены' };
  });
}

export async function setSubscriptionAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('accounts.subscription', async () => {
    assertSameOrigin();
    const actor = await requirePermission('accounts.manage');
    const raw = formToObject(form, ['userId', 'mode', 'days', 'date']);
    const parsed = setSubscriptionSchema.safeParse({
      ...raw,
      days: raw.days ? raw.days : undefined,
      date: raw.date ? raw.date : undefined,
    });
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    const next = await setSubscription(actor, parsed.data.userId, parsed.data, getRequestMeta());
    revalidatePath(PATH);
    return {
      ok: true,
      message: next
        ? `Подписка до ${new Date(next).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })}`
        : 'Подписка снята',
    };
  });
}

export async function resetPasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('accounts.reset_password', async () => {
    assertSameOrigin();
    const actor = await requirePermission('accounts.manage');
    const parsed = resetPasswordSchema.safeParse(formToObject(form, ['userId', 'password']));
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    await resetAccountPassword(actor, parsed.data.userId, parsed.data.password, getRequestMeta());
    revalidatePath(PATH);
    return { ok: true, message: 'Пароль сброшен, все сессии пользователя завершены' };
  });
}

export async function setOcrLimitAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('accounts.ocr_limit', async () => {
    assertSameOrigin();
    const actor = await requirePermission('accounts.manage');
    const parsed = setOcrLimitSchema.safeParse(formToObject(form, ['userId', 'limit']));
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    await setOcrLimit(actor, parsed.data.userId, parsed.data.limit, getRequestMeta());
    revalidatePath(PATH);
    return { ok: true, message: parsed.data.limit === 0 ? 'Распознавание скриншотов выключено' : `Лимит: ${parsed.data.limit} скриншотов в месяц` };
  });
}
