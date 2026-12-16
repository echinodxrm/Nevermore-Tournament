'use server';

import { redirect } from 'next/navigation';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { teamCaptainsSchema, teamCreateSchema, teamRefSchema, teamUpdateSchema } from '@/features/teams/teams.schemas';
import { createTeam, deleteTeam, removeTeamLogo, setTeamCaptains, updateTeam, uploadTeamLogo } from '@/features/teams/teams.service';

const TEAM_KEYS = ['teamId', 'name', 'tag', 'aliases', 'note', 'confirmNew'] as const;

export async function createTeamAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let createdId: string | null = null;
  const result = await runAction<undefined>('teams.create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(teamCreateSchema, form, TEAM_KEYS);
    if (!p.ok) return p.result;
    createdId = (await createTeam(user, p.data, getRequestMeta())).id;
    return { ok: true };
  });
  if (result.ok && createdId) {
    revalidateEverything();
    redirect(`/panel/teams/${createdId}?created=1`);
  }
  return result;
}

export async function updateTeamAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('teams.update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(teamUpdateSchema, form, TEAM_KEYS);
    if (!p.ok) return p.result;
    const { teamId, ...fields } = p.data;
    await updateTeam(user, teamId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Карточка команды сохранена' };
  });
}

export async function setTeamCaptainsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('teams.captains', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(teamCaptainsSchema, form, ['teamId', 'primaryUsername', 'primaryTelegramId', 'extraUsername', 'extraTelegramId']);
    if (!p.ok) return p.result;
    const { teamId, ...captains } = p.data;
    await setTeamCaptains(user, teamId, captains, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Капитаны сохранены' };
  });
}

export async function uploadTeamLogoAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('teams.logo', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(teamRefSchema, form, ['teamId']);
    if (!p.ok) return p.result;
    const file = form.get('file');
    if (!(file instanceof File)) return { ok: false, error: 'Выберите файл PNG, JPG или WEBP' };
    await uploadTeamLogo(user, p.data.teamId, file, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Логотип обновлён' };
  });
}

export async function removeTeamLogoAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('teams.logo_remove', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(teamRefSchema, form, ['teamId']);
    if (!p.ok) return p.result;
    await removeTeamLogo(user, p.data.teamId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Логотип удалён' };
  });
}

export async function deleteTeamAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let deleted = false;
  const result = await runAction<undefined>('teams.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(teamRefSchema, form, ['teamId']);
    if (!p.ok) return p.result;
    await deleteTeam(user, p.data.teamId, getRequestMeta());
    deleted = true;
    return { ok: true };
  });
  if (result.ok && deleted) {
    revalidateEverything();
    redirect('/panel/teams?deleted=1');
  }
  return result;
}
