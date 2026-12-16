'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction, zodFieldErrors } from '@/lib/action-runner.server';
import { uuidField } from '@/lib/form-fields.schemas';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { claimSlot, moveSlot, quickCreateAndClaim, releaseSlot, replaceSlotTeam, setSlotConfirmed, setSlotVip } from '@/features/slots/slots.service';
import { searchTeamsForGroup } from '@/features/teams/teams.service';
import { quickTeamSchema } from '@/features/teams/teams.schemas';
import type { TeamPickItem } from '@/features/teams/teams.types';

const slotRef = z.object({ tournamentId: uuidField, groupId: uuidField, slotId: uuidField });
const optionalSlotNumber = z
  .union([z.coerce.number().int().min(1).max(200), z.literal(''), z.undefined(), z.null()])
  .transform((v) => (typeof v === 'number' ? v : null));

const claimSchema = z.object({ tournamentId: uuidField, groupId: uuidField, teamId: uuidField, slotNumber: optionalSlotNumber });

function overflowMessage(r: { slotNumber: number; overflow: boolean; filled: number; capacity: number }): string {
  return r.overflow
    ? `Команда вписана в слот ${r.slotNumber}. Перевес: ${r.filled}/${r.capacity} — проверьте баннер и резерв`
    : `Команда вписана в слот ${r.slotNumber}`;
}

/** Поиск для «Вписать» (вызывается из клиента по мере ввода). */
export async function searchTeamsForSlotAction(input: { tournamentId: string; groupId: string; query: string }): Promise<ActionResult<TeamPickItem[]>> {
  return runAction('slots.search', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = z.object({ tournamentId: uuidField, groupId: uuidField, query: z.string().max(48) }).safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    const data = await searchTeamsForGroup(user, parsed.data.tournamentId, parsed.data.groupId, parsed.data.query);
    return { ok: true, data };
  });
}

export async function claimSlotAction(input: { tournamentId: string; groupId: string; teamId: string; slotNumber: number | null }): Promise<ActionResult> {
  return runAction('slots.claim', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = claimSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    const r = await claimSlot(user, parsed.data.tournamentId, parsed.data.groupId, parsed.data.teamId, parsed.data.slotNumber, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: overflowMessage(r) };
  });
}

export async function quickCreateTeamAction(input: { tournamentId: string; groupId: string; name: string; tag: string; slotNumber: number | null }): Promise<ActionResult> {
  return runAction('slots.quick_create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = quickTeamSchema.safeParse({ ...input, slotNumber: input.slotNumber ?? undefined });
    if (!parsed.success) return { ok: false, error: 'Проверьте название и тег', fieldErrors: zodFieldErrors(parsed.error) };
    const r = await quickCreateAndClaim(user, { ...parsed.data, slotNumber: parsed.data.slotNumber ?? null }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Новая команда создана в библиотеке и ${r.overflow ? 'вписана сверх вместимости' : 'вписана'} в слот ${r.slotNumber}` };
  });
}

export async function replaceSlotTeamAction(input: { tournamentId: string; groupId: string; slotId: string; teamId: string }): Promise<ActionResult> {
  return runAction('slots.replace', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = slotRef.extend({ teamId: uuidField }).safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    await replaceSlotTeam(user, parsed.data.tournamentId, parsed.data.groupId, parsed.data.slotId, parsed.data.teamId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Команда заменена (источник слота — «замена»)' };
  });
}

export async function releaseSlotAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('slots.release', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(slotRef, form, ['tournamentId', 'groupId', 'slotId']);
    if (!p.ok) return p.result;
    await releaseSlot(user, p.data.tournamentId, p.data.groupId, p.data.slotId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Команда убрана из группы, слот свободен' };
  });
}

export async function moveSlotAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('slots.move', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(slotRef.extend({ toGroupId: uuidField, toSlotNumber: optionalSlotNumber }), form, ['tournamentId', 'groupId', 'slotId', 'toGroupId', 'toSlotNumber']);
    if (!p.ok) return p.result;
    const r = await moveSlot(user, p.data.tournamentId, p.data.groupId, p.data.slotId, p.data.toGroupId, p.data.toSlotNumber, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: r.swapped ? `Команды поменялись местами (слот ${r.slotNumber})` : `Команда перенесена в слот ${r.slotNumber}` };
  });
}

export async function setSlotConfirmedAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('slots.confirm', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(slotRef.extend({ confirmed: z.enum(['true', 'false']).transform((v) => v === 'true') }), form, ['tournamentId', 'groupId', 'slotId', 'confirmed']);
    if (!p.ok) return p.result;
    await setSlotConfirmed(user, p.data.tournamentId, p.data.groupId, p.data.slotId, p.data.confirmed, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.confirmed ? 'Участие подтверждено' : 'Подтверждение снято' };
  });
}

export async function setSlotVipAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('slots.vip', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(slotRef.extend({ vip: z.enum(['true', 'false']).transform((v) => v === 'true') }), form, ['tournamentId', 'groupId', 'slotId', 'vip']);
    if (!p.ok) return p.result;
    await setSlotVip(user, p.data.tournamentId, p.data.groupId, p.data.slotId, p.data.vip, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.vip ? 'VIP поставлен' : 'VIP снят' };
  });
}
