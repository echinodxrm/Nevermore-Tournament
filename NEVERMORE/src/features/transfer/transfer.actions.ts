'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { parseAnnouncement } from '@/features/transfer/transfer-ai.server';
import { importTournament, type TransferResult } from '@/features/transfer/transfer.service';
import { externalKeyFor, transferPlanSchema, type TransferPlan } from '@/features/transfer/transfer.helpers';

/** Шаг 1: текст анонса → план (через ИИ). Ничего не создаёт. */
export async function parseAnnouncementAction(form: FormData): Promise<ActionResult<TransferPlan>> {
  return runAction<TransferPlan>('transfer.parse', async () => {
    assertSameOrigin();
    await requireUser();
    const text = form.get('text');
    if (typeof text !== 'string') return { ok: false, error: 'Вставьте текст анонса' };
    return { ok: true, data: await parseAnnouncement(text) };
  });
}

/** Шаг 2: план (JSON) + шапка → турнир-черновик. Повтор того же плана не создаёт второй турнир. */
export async function importTournamentAction(form: FormData): Promise<ActionResult<TransferResult>> {
  return runAction<TransferResult>('transfer.import', async () => {
    assertSameOrigin();
    const user = await requireUser();
    let raw: unknown = null;
    const planField = form.get('plan');
    const planFile = form.get('planFile');
    try {
      if (planFile instanceof File && planFile.size > 0) {
        if (planFile.size > 200_000) return { ok: false, error: 'Файл плана больше 200 КБ' };
        raw = JSON.parse(await planFile.text());
      } else if (typeof planField === 'string' && planField.length <= 200_000) {
        raw = JSON.parse(planField);
      }
    } catch {
      return { ok: false, error: 'План не читается: это должен быть JSON' };
    }
    const parsed = transferPlanSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { ok: false, error: `План: ${issue?.path.join('.') || 'поле'} — ${issue?.message ?? 'ошибка'}` };
    }
    const plan = { ...parsed.data, externalKey: parsed.data.externalKey ?? externalKeyFor(parsed.data) };
    const banner = form.get('banner');
    const result = await importTournament(user, plan, banner instanceof File && banner.size > 0 ? banner : null, getRequestMeta());
    revalidateEverything();
    return {
      ok: true,
      data: result,
      message: result.duplicate ? 'Этот турнир уже перенесён — открываем его' : `Черновик создан: стадий ${result.stages}, групп ${result.groups}`,
    };
  });
}
