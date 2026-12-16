'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { uuidField } from '@/lib/form-fields.schemas';
import { BROADCAST_TEXT_MAX } from '@/features/broadcasts/broadcast.helpers';
import { countRecipients, sendBroadcast } from '@/features/broadcasts/broadcast.service';

const targetSchema = z
  .object({
    audience: z.enum(['tournament', 'stage', 'group', 'platform']),
    tournamentId: uuidField.nullable(),
    scopeId: uuidField.nullable(),
  })
  .refine((v) => (v.audience === 'platform') === (v.tournamentId === null), 'Неверная аудитория');

const sendSchema = z.object({
  target: targetSchema,
  text: z.string().trim().min(5, 'Слишком коротко').max(BROADCAST_TEXT_MAX, `До ${BROADCAST_TEXT_MAX} символов`),
  /** Подтверждение: сколько получателей видел автор — если стало больше, отправка не идёт */
  expected: z.number().int().min(1).max(100000),
});

export async function previewBroadcastAction(input: unknown): Promise<ActionResult<{ count: number; limit: number }>> {
  return runAction<{ count: number; limit: number }>('broadcast.preview', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = targetSchema.safeParse(input);
    if (!p.success) return { ok: false, error: 'Неверная аудитория' };
    return { ok: true, data: await countRecipients(user, p.data) };
  });
}

export async function sendBroadcastAction(input: unknown): Promise<ActionResult> {
  return runAction('broadcast.send', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = sendSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? 'Проверьте поля' };
    const now = await countRecipients(user, p.data.target);
    if (now.count > p.data.expected) return { ok: false, error: `Получателей стало больше (${now.count}) — проверьте и подтвердите ещё раз` };
    const n = await sendBroadcast(user, p.data.target, p.data.text, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Рассылка поставлена в очередь бота: ${n} получателей. Сообщения уходят пачками, без нарушения лимитов Telegram` };
  });
}
