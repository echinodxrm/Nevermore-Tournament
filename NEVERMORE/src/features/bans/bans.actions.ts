'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { banCreateSchema, banRefSchema } from '@/features/bans/bans.schemas';
import { createBan, deleteBan } from '@/features/bans/bans.service';

export async function createBanAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('bans.create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(banCreateSchema, form, ['kind', 'target', 'reason', 'days', 'platform']);
    if (!p.ok) return p.result;
    await createBan(user, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Игрок в бан-листе: в заявках /proof он не будет засчитан' };
  });
}

export async function deleteBanAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('bans.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(banRefSchema, form, ['banId']);
    if (!p.ok) return p.result;
    await deleteBan(user, p.data.banId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Бан снят' };
  });
}
