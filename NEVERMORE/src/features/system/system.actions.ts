'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requirePermission } from '@/features/auth/auth.guards';
import { queueControlSchema, retryJobSchema } from '@/features/system/system.schemas';
import { retryDeadJob, setQueueControl } from '@/features/system/system-health.service';

export async function retryDeadJobAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('system.retry_job', async () => {
    assertSameOrigin();
    const user = await requirePermission('system.health.view');
    const p = parseForm(retryJobSchema, form, ['jobId']);
    if (!p.ok) return p.result;
    await retryDeadJob(user, p.data.jobId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Задача №${p.data.jobId} снова в очереди` };
  });
}

export async function setQueueControlAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('system.queue_control', async () => {
    assertSameOrigin();
    const user = await requirePermission('system.health.view');
    const p = parseForm(queueControlSchema, form, ['scope', 'paused', 'reason']);
    if (!p.ok) return p.result;
    await setQueueControl(user, p.data.scope, p.data.paused, p.data.reason, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.paused ? `Пауза включена: ${p.data.scope}` : `Пауза снята: ${p.data.scope}` };
  });
}
