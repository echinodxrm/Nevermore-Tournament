'use server';

import { redirect } from 'next/navigation';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import {
  groupBulkSchema,
  groupCreateSchema,
  groupRefSchema,
  groupStatusSchema,
  groupUpdateSchema,
  matchUpdateSchema,
  stageFieldsSchema,
  stageMoveSchema,
  stageRefSchema,
  stageUpdateSchema,
} from '@/features/stages/stages.schemas';
import {
  createGroup,
  createGroupsBulk,
  createStage,
  deleteGroup,
  deleteStage,
  moveStage,
  refreshStageSnapshot,
  setGroupStatus,
  updateGroup,
  updateMatch,
  updateStage,
  shiftStageGroups,
  setGroupAutoSlotFrom,
  setStageStream,
  setStageCover,
} from '@/features/stages/stages.service';
import { groupStatusLabel } from '@/lib/helpers.format';
import { z } from 'zod';
import { checkboxField, uuidField } from '@/lib/form-fields.schemas';
import { structurePlanSchema } from '@/features/stages/structure.schemas';
import { createStructure } from '@/features/stages/structure.service';

const STAGE_KEYS = ['tournamentId', 'stageId', 'name', 'status', 'isFinal', 'mapPreset', 'gamesCount', 'gameIntervalMinutes', 'gameMinutes', 'scheduleChoice'] as const;
const GROUP_KEYS = ['tournamentId', 'stageId', 'groupId', 'name', 'capacity', 'startsAt', 'mapName', 'confirmDeadline', 'status'] as const;
const GROUP_CREATE_KEYS = [...GROUP_KEYS, 'scheduleChoice', 'startDate'] as const;

export async function createStageAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(stageFieldsSchema, form, STAGE_KEYS);
    if (!p.ok) return p.result;
    const { tournamentId, ...fields } = p.data;
    await createStage(user, tournamentId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Стадия «${fields.name}» добавлена` };
  });
}

export async function updateStageAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(stageUpdateSchema, form, STAGE_KEYS);
    if (!p.ok) return p.result;
    const { tournamentId, stageId, ...fields } = p.data;
    await updateStage(user, tournamentId, stageId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Стадия сохранена' };
  });
}

export async function deleteStageAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(stageRefSchema, form, ['tournamentId', 'stageId']);
    if (!p.ok) return p.result;
    await deleteStage(user, p.data.tournamentId, p.data.stageId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Стадия удалена' };
  });
}

export async function moveStageAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.move', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(stageMoveSchema, form, ['tournamentId', 'stageId', 'direction']);
    if (!p.ok) return p.result;
    await moveStage(user, p.data.tournamentId, p.data.stageId, p.data.direction);
    revalidateEverything();
    return { ok: true };
  });
}

export async function refreshSnapshotAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.snapshot', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(stageRefSchema, form, ['tournamentId', 'stageId']);
    if (!p.ok) return p.result;
    await refreshStageSnapshot(user, p.data.tournamentId, p.data.stageId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Снимок очков обновлён: таблицы стадии пересчитаны по текущим настройкам турнира' };
  });
}

export async function createGroupAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('groups.create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupCreateSchema, form, GROUP_CREATE_KEYS);
    if (!p.ok) return p.result;
    const { tournamentId, stageId, scheduleChoice, startDate, ...fields } = p.data;
    const r = await createGroup(user, tournamentId, stageId, fields, getRequestMeta(), scheduleChoice ? { choice: scheduleChoice, date: startDate } : null);
    revalidateEverything();
    return { ok: true, message: `Группа «${fields.name}» создана${r.stageNote ? `. ${r.stageNote}` : ''}` };
  });
}

export async function createGroupsBulkAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('groups.bulk', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupBulkSchema, form, ['tournamentId', 'stageId', 'count', 'naming', 'prefix', 'capacity', 'firstStartsAt', 'gapMinutes', 'scheduleChoice', 'firstDate', 'perSlot']);
    if (!p.ok) return p.result;
    const { tournamentId, stageId, ...input } = p.data;
    const r = await createGroupsBulk(user, tournamentId, stageId, input, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Создано групп: ${r.created}${r.stageNote ? `. ${r.stageNote}` : ''}` };
  });
}

export async function updateGroupAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('groups.update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupUpdateSchema, form, GROUP_KEYS);
    if (!p.ok) return p.result;
    const { tournamentId, groupId, ...fields } = p.data;
    await updateGroup(user, tournamentId, groupId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Группа сохранена' };
  });
}

export async function setGroupStatusAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('groups.status', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupStatusSchema, form, ['tournamentId', 'groupId', 'status']);
    if (!p.ok) return p.result;
    await setGroupStatus(user, p.data.tournamentId, p.data.groupId, p.data.status, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Статус: ${groupStatusLabel[p.data.status]}` };
  });
}

export async function deleteGroupAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let target: string | null = null;
  const result = await runAction<undefined>('groups.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupRefSchema, form, ['tournamentId', 'groupId']);
    if (!p.ok) return p.result;
    await deleteGroup(user, p.data.tournamentId, p.data.groupId, getRequestMeta());
    target = `/panel/tournaments/${p.data.tournamentId}/stages?groupDeleted=1`;
    return { ok: true };
  });
  if (result.ok && target) {
    revalidateEverything();
    redirect(target);
  }
  return result;
}

export async function updateMatchAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('matches.update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(matchUpdateSchema, form, ['tournamentId', 'groupId', 'matchId', 'startsAt', 'mapName', 'status']);
    if (!p.ok) return p.result;
    const { tournamentId, groupId, matchId, ...fields } = p.data;
    await updateMatch(user, tournamentId, groupId, matchId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Игра сохранена' };
  });
}

/** «Мастер структуры»: план приходит JSON-полем `plan` из формы в браузере. */
export async function createStructureAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.structure', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const raw = form.get('plan');
    if (typeof raw !== 'string' || raw.length > 20_000) return { ok: false, error: 'Нет данных формы' };
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'Нет данных формы' };
    }
    const parsed = structurePlanSchema.safeParse(json);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Проверьте поля' };
    const r = await createStructure(user, parsed.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Готово: стадий ${r.stages}, групп ${r.groups}. Время игр и правила проходки уже настроены` };
  });
}

const shiftSchema = z.object({
  tournamentId: uuidField,
  stageId: uuidField,
  minutes: z.coerce.number().int('Целое число минут').min(-1440, 'Не больше суток назад').max(1440, 'Не больше суток вперёд').refine((v) => v !== 0, 'Укажите сдвиг'),
  groupIds: z.array(uuidField).min(1, 'Выберите группы').max(100),
});

/** Сдвинуть время нескольких групп стадии (B, массовые действия). */
export async function shiftStageGroupsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stage.groups_shift', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = shiftSchema.safeParse({
      tournamentId: form.get('tournamentId'),
      stageId: form.get('stageId'),
      minutes: form.get('minutes'),
      groupIds: form.getAll('groupIds').filter((v): v is string => typeof v === 'string'),
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Проверьте поля' };
    const r = await shiftStageGroups(user, parsed.data.tournamentId, parsed.data.stageId, { minutes: parsed.data.minutes, groupIds: parsed.data.groupIds }, getRequestMeta());
    revalidateEverything();
    if (r.shifted === 0) return { ok: false, error: 'Сдвигать нечего: у выбранных групп нет времени или они уже идут' };
    return { ok: true, message: `Сдвинуто групп: ${r.shifted}${r.skipped ? `, пропущено (идут, завершены или без времени): ${r.skipped}` : ''}. Несыгранные игры помечены «перенесён»` };
  });
}

export async function setGroupAutoSlotFromAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('groups.auto_slot_from', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupRefSchema.extend({ autoSlotFrom: z.coerce.number().int('Целое число').min(1, 'От 1').max(100, 'До 100') }), form, ['tournamentId', 'groupId', 'autoSlotFrom']);
    if (!p.ok) return p.result;
    await setGroupAutoSlotFrom(user, p.data.tournamentId, p.data.groupId, p.data.autoSlotFrom, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Авторегистрация — со слота ${p.data.autoSlotFrom}` };
  });
}

export async function setStageStreamAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.stream', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(
      stageRefSchema.extend({
        url: z
          .string()
          .trim()
          .max(300, 'До 300 символов')
          .transform((v) => (v === '' ? null : v)),
        enabled: checkboxField,
      }),
      form,
      ['tournamentId', 'stageId', 'url', 'enabled'],
    );
    if (!p.ok) return p.result;
    await setStageStream(user, p.data.tournamentId, p.data.stageId, { url: p.data.url, enabled: p.data.enabled }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.enabled ? 'Трансляция показывается на странице турнира' : 'Трансляция скрыта' };
  });
}

export async function setStageCoverAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('stages.cover', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(stageRefSchema.extend({ assetId: z.union([uuidField, z.literal('')]).transform((v) => (v === '' ? null : v)) }), form, ['tournamentId', 'stageId', 'assetId']);
    if (!p.ok) return p.result;
    await setStageCover(user, p.data.tournamentId, p.data.stageId, p.data.assetId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.assetId ? 'Обложка стадии поставлена' : 'Обложка снята — показывается шапка турнира' };
  });
}
