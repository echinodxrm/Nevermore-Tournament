'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import { uuidField } from '@/lib/form-fields.schemas';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { decideRoster, linkRosterTeam, removeRosterMember } from '@/features/proofs/proofs.service';

const decideSchema = z.object({ tournamentId: uuidField, rosterId: uuidField, decision: z.enum(['accept', 'release']) });
const memberSchema = z.object({ tournamentId: uuidField, rosterId: uuidField, telegramUserId: z.coerce.number().int().positive() });
const linkSchema = z.object({ tournamentId: uuidField, rosterId: uuidField, teamId: uuidField });

export async function decideRosterAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('proofs.decide', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(decideSchema, form, ['tournamentId', 'rosterId', 'decision']);
    if (!p.ok) return p.result;
    await decideRoster(user, p.data.tournamentId, p.data.rosterId, p.data.decision, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.decision === 'accept' ? 'Состав принят' : 'Состав освобождён: аккаунты можно подать снова' };
  });
}

export async function removeRosterMemberAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('proofs.member_remove', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(memberSchema, form, ['tournamentId', 'rosterId', 'telegramUserId']);
    if (!p.ok) return p.result;
    await removeRosterMember(user, p.data.tournamentId, p.data.rosterId, p.data.telegramUserId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Игрок снят с состава' };
  });
}

export async function linkRosterTeamAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('proofs.link', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(linkSchema, form, ['tournamentId', 'rosterId', 'teamId']);
    if (!p.ok) return p.result;
    await linkRosterTeam(user, p.data.tournamentId, p.data.rosterId, p.data.teamId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Состав связан с командой' };
  });
}
