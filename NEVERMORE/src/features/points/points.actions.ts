'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { applyTemplateSchema, templateFieldsSchema, templateRefSchema, templateUpdateSchema, tournamentPointsSchema } from '@/features/points/points.schemas';
import { applyTemplateToTournament, createTemplate, deleteTemplate, updateTemplate, updateTournamentPoints } from '@/features/points/points.service';

const TEMPLATE_KEYS = ['templateId', 'name', 'placementPoints', 'killPoints'] as const;

export async function createTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('points.template_create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(templateFieldsSchema, form, TEMPLATE_KEYS);
    if (!p.ok) return p.result;
    await createTemplate(user, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Шаблон «${p.data.name}» создан` };
  });
}

export async function updateTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('points.template_update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(templateUpdateSchema, form, TEMPLATE_KEYS);
    if (!p.ok) return p.result;
    const { templateId, ...fields } = p.data;
    await updateTemplate(user, templateId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шаблон сохранён. Уже стартовавшие стадии считаются по своим снимкам и не меняются' };
  });
}

export async function deleteTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('points.template_delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(templateRefSchema, form, ['templateId']);
    if (!p.ok) return p.result;
    await deleteTemplate(user, p.data.templateId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шаблон удалён' };
  });
}

export async function updateTournamentPointsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('points.tournament_update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(tournamentPointsSchema, form, ['tournamentId', 'placementPoints', 'killPoints', 'maxTeamKills', 'tb1', 'tb2', 'tb3', 'tb4', 'tb5', 'tb6']);
    if (!p.ok) return p.result;
    const { tournamentId, ...fields } = p.data;
    await updateTournamentPoints(user, tournamentId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Очки турнира сохранены. Стадии со снимком пересчитаются только после «Обновить снимок»' };
  });
}

export async function applyTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('points.apply_template', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(applyTemplateSchema, form, ['tournamentId', 'templateId']);
    if (!p.ok) return p.result;
    await applyTemplateToTournament(user, p.data.tournamentId, p.data.templateId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шаблон применён: значения скопированы в турнир' };
  });
}
