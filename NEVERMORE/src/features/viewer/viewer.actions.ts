'use server';

import { revalidatePath } from 'next/cache';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { pollViewerLogin, startViewerLogin, viewerLogout } from '@/features/viewer/viewer-auth.service';

export async function startViewerLoginAction(): Promise<ActionResult<{ link: string }>> {
  return runAction('viewer.login_start', async () => {
    assertSameOrigin();
    const r = await startViewerLogin(getRequestMeta().ip);
    return { ok: true, data: { link: r.link } };
  });
}

export async function pollViewerLoginAction(): Promise<ActionResult<{ status: 'done' | 'waiting' | 'expired' }>> {
  return runAction('viewer.login_poll', async () => {
    assertSameOrigin();
    const status = await pollViewerLogin();
    if (status === 'done') revalidatePath('/advent');
    return { ok: true, data: { status } };
  });
}

export async function viewerLogoutAction(): Promise<ActionResult> {
  return runAction('viewer.logout', async () => {
    assertSameOrigin();
    viewerLogout();
    revalidatePath('/advent');
    return { ok: true };
  });
}
