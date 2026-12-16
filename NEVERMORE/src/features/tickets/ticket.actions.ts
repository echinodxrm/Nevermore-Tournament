'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { uuidField } from '@/lib/form-fields.schemas';
import { reissueTicket } from '@/features/tickets/ticket.service';

const schema = z.object({ tournamentId: uuidField, groupId: uuidField, slotNumber: z.coerce.number().int().min(1).max(200) });

export async function reissueTicketAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('slot.ticket_reissue', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(schema, form, ['tournamentId', 'groupId', 'slotNumber']);
    if (!p.ok) return p.result;
    await reissueTicket(user, p.data.tournamentId, p.data.groupId, p.data.slotNumber, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Билет слота ${p.data.slotNumber} перевыпущен — старая ссылка больше не работает` };
  });
}
