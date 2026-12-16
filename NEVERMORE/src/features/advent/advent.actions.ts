'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { assertSameOrigin } from '@/lib/request-context.server';
import { runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { getViewer } from '@/features/viewer/viewer-auth.service';
import { openAdventDay, setAdventNotify } from '@/features/advent/advent.service';
import type { OpenResult } from '@/features/advent/advent.types';

/** Действия зрителя в адвенте (сайт). Вход — через бота, не через панель. */

export async function openAdventDayAction(input: { day: number }): Promise<ActionResult<OpenResult>> {
  return runAction('advent.open', async () => {
    assertSameOrigin();
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: 'Войдите через Telegram, чтобы открывать дни' };
    const parsed = z.object({ day: z.number().int().min(1).max(31) }).safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Неверный день' };
    const result = await openAdventDay(viewer, parsed.data.day);
    if (result.ok) revalidatePath('/advent');
    return { ok: true, data: result };
  });
}

export async function setAdventNotifyAction(input: { notify: boolean }): Promise<ActionResult> {
  return runAction('advent.notify', async () => {
    assertSameOrigin();
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: 'Войдите через Telegram' };
    await setAdventNotify(viewer, input.notify === true);
    revalidatePath('/advent');
    return { ok: true, message: input.notify ? 'Бот напомнит о новом дне' : 'Напоминания выключены' };
  });
}
