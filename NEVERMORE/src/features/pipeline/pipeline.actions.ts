'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import { checkboxField, intField, mskDateTime, uuidField } from '@/lib/form-fields.schemas';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import {
  addQualification,
  computeAndApply,
  removeQualification,
  resendInvites,
  rollbackEntry,
  saveRule,
  saveWindow,
  withdrawQualification,
} from '@/features/pipeline/pipeline.service';

const ref = { tournamentId: uuidField, stageId: uuidField };
const ruleSchema = z.object({
  ...ref,
  sourceStageId: z.union([uuidField, z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
  mode: z.enum(['top_per_group', 'top_overall', 'manual']),
  count: intField(1, 200, 'Проходят'),
  reserveCount: intField(0, 50, 'Резерв'),
  reserveWindowMinutes: intField(10, 1440, 'Окно резерва'),
  requireProof: checkboxField,
});
const windowSchema = z.object({ ...ref, opensAt: mskDateTime, closesAt: mskDateTime });
const stageRef = z.object(ref);
const qualRef = z.object({ ...ref, qualificationId: uuidField });
const addSchema = z.object({ ...ref, teamId: uuidField, asReserve: checkboxField });
const logRef = z.object({ ...ref, logId: z.coerce.number().int().positive() });

function act(name: string, fn: (form: FormData) => Promise<ActionResult>) {
  return (_prev: ActionResult | null, form: FormData) =>
    runAction(name, async () => {
      assertSameOrigin();
      const r = await fn(form);
      if (r.ok) revalidateEverything();
      return r;
    });
}

export async function saveRuleAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.rule', async (f) => {
    const user = await requireUser();
    const p = parseForm(ruleSchema, f, ['tournamentId', 'stageId', 'sourceStageId', 'mode', 'count', 'reserveCount', 'reserveWindowMinutes', 'requireProof']);
    if (!p.ok) return p.result;
    const { tournamentId, stageId, ...rule } = p.data;
    await saveRule(user, tournamentId, stageId, rule, getRequestMeta());
    return { ok: true, message: 'Правило сохранено' };
  })(prev, form);
}

export async function computeAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.compute', async (f) => {
    const user = await requireUser();
    const p = parseForm(stageRef, f, ['tournamentId', 'stageId']);
    if (!p.ok) return p.result;
    const n = await computeAndApply(user, p.data.tournamentId, p.data.stageId, getRequestMeta());
    return { ok: true, message: n === 0 ? 'Новых команд нет: все уже в списке' : `В список добавлено: ${n}` };
  })(prev, form);
}

export async function saveWindowAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.window', async (f) => {
    const user = await requireUser();
    const p = parseForm(windowSchema, f, ['tournamentId', 'stageId', 'opensAt', 'closesAt']);
    if (!p.ok) return p.result;
    if (!p.data.opensAt || !p.data.closesAt) return { ok: false, error: 'Укажите открытие и дедлайн' };
    await saveWindow(user, p.data.tournamentId, p.data.stageId, p.data.opensAt, p.data.closesAt, getRequestMeta());
    return { ok: true, message: 'Окно сохранено. Бот разошлёт приглашения в момент открытия' };
  })(prev, form);
}

export async function resendInvitesAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.resend', async (f) => {
    const user = await requireUser();
    const p = parseForm(stageRef, f, ['tournamentId', 'stageId']);
    if (!p.ok) return p.result;
    const n = await resendInvites(user, p.data.tournamentId, p.data.stageId, getRequestMeta());
    return { ok: true, message: n === 0 ? 'Некому: все ответили' : `Приглашения уйдут повторно (${n}) в течение минуты, если окно открыто` };
  })(prev, form);
}

export async function addQualificationAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.add', async (f) => {
    const user = await requireUser();
    const p = parseForm(addSchema, f, ['tournamentId', 'stageId', 'teamId', 'asReserve']);
    if (!p.ok) return p.result;
    await addQualification(user, p.data.tournamentId, p.data.stageId, p.data.teamId, p.data.asReserve, getRequestMeta());
    return { ok: true, message: p.data.asReserve ? 'Добавлена в резерв' : 'Добавлена в допущенные' };
  })(prev, form);
}

export async function removeQualificationAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.remove', async (f) => {
    const user = await requireUser();
    const p = parseForm(qualRef, f, ['tournamentId', 'stageId', 'qualificationId']);
    if (!p.ok) return p.result;
    await removeQualification(user, p.data.tournamentId, p.data.stageId, p.data.qualificationId, getRequestMeta());
    return { ok: true, message: 'Убрана из списка (можно откатить в журнале)' };
  })(prev, form);
}

export async function withdrawQualificationAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.withdraw', async (f) => {
    const user = await requireUser();
    const p = parseForm(qualRef, f, ['tournamentId', 'stageId', 'qualificationId']);
    if (!p.ok) return p.result;
    await withdrawQualification(user, p.data.tournamentId, p.data.stageId, p.data.qualificationId, getRequestMeta());
    return { ok: true, message: 'Команда снята, место предложено резерву' };
  })(prev, form);
}

export async function rollbackAction(prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return act('pipeline.rollback', async (f) => {
    const user = await requireUser();
    const p = parseForm(logRef, f, ['tournamentId', 'stageId', 'logId']);
    if (!p.ok) return p.result;
    await rollbackEntry(user, p.data.tournamentId, p.data.stageId, p.data.logId, getRequestMeta());
    return { ok: true, message: 'Откачено' };
  })(prev, form);
}
