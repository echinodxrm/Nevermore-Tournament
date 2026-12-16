'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { uuidField } from '@/lib/form-fields.schemas';
import { hasOpenDispute, resolveDispute } from '@/features/disputes/disputes.service';
import { afterPublishChange } from '@/features/results/results-autopost.service';
import { getDb, unwrapMaybe } from '@/lib/database.client';

const schema = z.object({
  tournamentId: uuidField,
  disputeId: uuidField,
  decision: z.enum(['accepted', 'rejected']),
  resolution: z.string().trim().min(3, 'Напишите решение — его увидит капитан').max(1000, 'До 1000 символов'),
});

export async function resolveDisputeAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('dispute.resolve', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(schema, form, ['tournamentId', 'disputeId', 'decision', 'resolution']);
    if (!p.ok) return p.result;
    const { matchId, groupId } = await resolveDispute(user, p.data.tournamentId, p.data.disputeId, p.data, getRequestMeta());
    // Жалоб по игре больше нет — отложенный автопост уходит (если игра опубликована)
    if (!(await hasOpenDispute(matchId))) {
      const m = unwrapMaybe(await getDb().from('matches').select('finalized_revision').eq('id', matchId).maybeSingle(), 'disputes.match_state') as { finalized_revision: number | null } | null;
      if (m?.finalized_revision !== null && m?.finalized_revision !== undefined) await afterPublishChange(user, p.data.tournamentId, groupId, matchId, true);
    }
    revalidateEverything();
    return {
      ok: true,
      message:
        p.data.decision === 'accepted'
          ? 'Жалоба принята, капитан получит ответ. Если нужно — исправьте результаты игры и опубликуйте заново'
          : 'Жалоба отклонена, капитан получит ответ',
    };
  });
}
