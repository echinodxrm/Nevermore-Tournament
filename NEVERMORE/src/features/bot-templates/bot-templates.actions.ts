'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { resetMyBotTemplate } from '@/features/bot-templates/bot-templates.service';

export async function resetBotTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('bot_templates.reset', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(z.object({ kind: z.enum(['teamlist', 'teamlist_row', 'teamlist_empty', 'lobby', 'register', 'payout']) }), form, ['kind']);
    if (!p.ok) return p.result;
    await resetMyBotTemplate(user, p.data.kind, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шаблон сброшен на стандартный' };
  });
}
