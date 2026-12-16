'use server';

import { revalidatePath } from 'next/cache';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requirePermission } from '@/features/auth/auth.guards';
import { issueLinkCode, unlinkTelegram } from '@/features/telegram-link/telegram-link.service';
import { formatLinkCode } from '@/lib/security/link-code.crypto';

export async function issueLinkCodeAction(
  _prev: ActionResult<{ code: string; expiresAt: string }> | null,
  _form: FormData,
): Promise<ActionResult<{ code: string; expiresAt: string }>> {
  return runAction('telegram.issue_code', async () => {
    assertSameOrigin();
    const user = await requirePermission('profile.manage');
    const issued = await issueLinkCode(user, getRequestMeta());
    return { ok: true, data: { code: formatLinkCode(issued.code), expiresAt: issued.expiresAt } };
  });
}

export async function unlinkTelegramAction(_prev: ActionResult | null, _form: FormData): Promise<ActionResult> {
  return runAction('telegram.unlink', async () => {
    assertSameOrigin();
    const user = await requirePermission('profile.manage');
    await unlinkTelegram(user, getRequestMeta());
    revalidatePath('/panel/profile');
    return { ok: true, message: 'Telegram отвязан' };
  });
}
