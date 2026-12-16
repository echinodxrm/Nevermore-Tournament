'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { checkboxField, uuidField } from '@/lib/form-fields.schemas';
import { requireUser } from '@/features/auth/auth.guards';
import { addPayments, deletePayment, requestSheetRebuild, savePaymentSettings } from '@/features/payments/payments.service';
import { CURRENCIES } from '@/features/payments/payments.parser';

export async function addPaymentsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('payments.add', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(
      z.object({ tournamentId: uuidField, stageId: uuidField, text: z.string().trim().min(3, 'Впишите оплату').max(4000, 'До 4000 символов'), currency: z.enum(CURRENCIES) }),
      form,
      ['tournamentId', 'stageId', 'text', 'currency'],
    );
    if (!p.ok) return p.result;
    const receipt = form.get('receipt');
    const r = await addPayments(user, p.data.tournamentId, { ...p.data, receipt: receipt instanceof File ? receipt : null }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Записано: ${r.saved}${r.errors.length ? `. Не понял: ${r.errors.slice(0, 3).join(' · ')}` : ''}` };
  });
}

export async function deletePaymentAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('payments.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(z.object({ tournamentId: uuidField, paymentId: uuidField }), form, ['tournamentId', 'paymentId']);
    if (!p.ok) return p.result;
    await deletePayment(user, p.data.tournamentId, p.data.paymentId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Оплата удалена — лист в таблице обновится в течение минуты' };
  });
}

export async function rebuildSheetAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('payments.rebuild', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(z.object({ tournamentId: uuidField }), form, ['tournamentId']);
    if (!p.ok) return p.result;
    await requestSheetRebuild(user, p.data.tournamentId);
    revalidateEverything();
    return { ok: true, message: 'Лист турнира пересоберётся в течение минуты' };
  });
}

export async function savePaymentSettingsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('payments.settings', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(z.object({ sheet: z.string().max(300, 'Слишком длинная ссылка').default(''), enabled: checkboxField }), form, ['sheet', 'enabled']);
    if (!p.ok) return p.result;
    await savePaymentSettings(user, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.enabled ? 'Таблица подключена — листы турниров появятся в течение минуты' : 'Настройки сохранены' };
  });
}
