'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { uuidField } from '@/lib/form-fields.schemas';
import { sendBanner } from '@/features/banners/group-banner.service';

const schema = z.object({ tournamentId: uuidField, groupId: uuidField, bindingId: uuidField });

export async function sendBannerAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('group.banner_send', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(schema, form, ['tournamentId', 'groupId', 'bindingId']);
    if (!p.ok) return p.result;
    await sendBanner(user, p.data.tournamentId, p.data.groupId, p.data.bindingId, getRequestMeta());
    return { ok: true, message: 'Баннер поставлен в очередь бота' };
  });
}
