'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { readPermissions, staffAddSchema, staffRemoveSchema, staffUpdateSchema } from '@/features/staff/staff.schemas';
import { addStaff, removeStaff, updateStaff } from '@/features/staff/staff.service';

export async function addStaffAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('staff.add', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(staffAddSchema, form, ['tournamentId', 'username', 'role']);
    if (!p.ok) return p.result;
    await addStaff(user, p.data.tournamentId, { username: p.data.username, role: p.data.role, permissions: readPermissions(form) }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `${p.data.username} добавлен(а) в команду турнира` };
  });
}

export async function updateStaffAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('staff.update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(staffUpdateSchema, form, ['tournamentId', 'staffId', 'role']);
    if (!p.ok) return p.result;
    await updateStaff(user, p.data.tournamentId, p.data.staffId, { role: p.data.role, permissions: readPermissions(form) }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Права сохранены' };
  });
}

export async function removeStaffAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('staff.remove', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(staffRemoveSchema, form, ['tournamentId', 'staffId']);
    if (!p.ok) return p.result;
    await removeStaff(user, p.data.tournamentId, p.data.staffId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Доступ к турниру отозван' };
  });
}
