'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import {
  scheduleTemplateFieldsSchema,
  scheduleTemplateRefSchema,
  scheduleTemplateUpdateSchema,
} from '@/features/stages/schedule-templates.schemas';
import { createScheduleTemplate, deleteScheduleTemplate, updateScheduleTemplate } from '@/features/stages/schedule-templates.service';

const KEYS = ['templateId', 'name', 'startTime', 'gamesCount', 'gameMinutes', 'breakMinutes'] as const;

export async function createScheduleTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('schedule.template_create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(scheduleTemplateFieldsSchema, form, KEYS);
    if (!p.ok) return p.result;
    await createScheduleTemplate(user, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Шаблон «${p.data.name}» создан — он появится в формах групп` };
  });
}

export async function updateScheduleTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('schedule.template_update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(scheduleTemplateUpdateSchema, form, KEYS);
    if (!p.ok) return p.result;
    const { templateId, ...fields } = p.data;
    await updateScheduleTemplate(user, templateId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шаблон сохранён. Уже созданные группы не меняются' };
  });
}

export async function deleteScheduleTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('schedule.template_delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(scheduleTemplateRefSchema, form, ['templateId']);
    if (!p.ok) return p.result;
    await deleteScheduleTemplate(user, p.data.templateId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шаблон удалён' };
  });
}
