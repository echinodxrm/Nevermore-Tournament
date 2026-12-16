'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { uuidField } from '@/lib/form-fields.schemas';
import { moderateLfg } from '@/features/community/lfg.service';

const schema = z.object({ postId: uuidField, action: z.enum(['hide', 'restore', 'delete']) });

export async function moderateLfgAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('community.moderate', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(schema, form, ['postId', 'action']);
    if (!p.ok) return p.result;
    await moderateLfg(user, p.data.postId, p.data.action, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.action === 'hide' ? 'Объявление скрыто' : p.data.action === 'restore' ? 'Объявление восстановлено, жалобы сброшены' : 'Объявление удалено' };
  });
}
