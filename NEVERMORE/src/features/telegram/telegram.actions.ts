'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { autopostSchema, autoupdateSchema, bindingRefSchema, groupRefSchema } from '@/features/telegram/telegram.schemas';
import { saveAutopostSettings } from '@/features/results/results-autopost.service';
import { deleteTeamlist, moveGroupsToThread, publishTeamlist, removeBinding, setTeamlistAutoupdate } from '@/features/telegram/telegram-bindings.service';
import { z } from 'zod';
import { uuidField } from '@/lib/form-fields.schemas';
import { connectTopic, setTeamlistFields } from '@/features/telegram/telegram-known.service';

export async function removeBindingAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.binding_remove', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(bindingRefSchema, form, ['tournamentId', 'bindingId']);
    if (!p.ok) return p.result;
    await removeBinding(user, p.data.tournamentId, p.data.bindingId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Привязка удалена. Уже опубликованные сообщения остаются в чате' };
  });
}

export async function publishTeamlistAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.teamlist_publish', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupRefSchema, form, ['tournamentId', 'groupId']);
    if (!p.ok) return p.result;
    const n = await publishTeamlist(user, p.data.tournamentId, p.data.groupId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: n === 1 ? 'Список поставлен в очередь бота' : `Список поставлен в очередь бота для ${n} чатов` };
  });
}

export async function deleteTeamlistAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.teamlist_delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(groupRefSchema, form, ['tournamentId', 'groupId']);
    if (!p.ok) return p.result;
    const n = await deleteTeamlist(user, p.data.tournamentId, p.data.groupId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: n === 0 ? 'Опубликованных списков нет' : 'Бот удалит опубликованный список' };
  });
}

export async function setTeamlistAutoupdateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.teamlist_autoupdate', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(autoupdateSchema, form, ['tournamentId', 'groupId', 'autoupdate']);
    if (!p.ok) return p.result;
    await setTeamlistAutoupdate(user, p.data.tournamentId, p.data.groupId, p.data.autoupdate, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.autoupdate ? 'Автообновление включено' : 'Автообновление выключено' };
  });
}

export async function saveAutopostAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.autopost', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(autopostSchema, form, ['tournamentId', 'enabled', 'templateId', 'streakTop']);
    if (!p.ok) return p.result;
    const ai = p.data.templateId === 'ai';
    await saveAutopostSettings(user, p.data.tournamentId, { enabled: p.data.enabled, templateId: ai ? null : p.data.templateId, streakTop: p.data.streakTop, aiImage: ai }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.enabled ? 'Автопост включён: итоги уйдут в тему после публикации каждой игры' : 'Автопост выключен' };
  });
}

const moveSchema = z.object({
  tournamentId: uuidField,
  targetBindingId: uuidField,
  purpose: z.enum(['teamlist', 'lobby']),
  groupIds: z.array(uuidField).min(1, 'Выберите группы').max(100),
});

export async function moveGroupsToThreadAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.groups_move', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = moveSchema.safeParse({
      tournamentId: form.get('tournamentId'),
      targetBindingId: form.get('targetBindingId'),
      purpose: form.get('purpose'),
      groupIds: form.getAll('groupIds').filter((v): v is string => typeof v === 'string'),
    });
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? 'Проверьте поля' };
    const n = await moveGroupsToThread(user, p.data.tournamentId, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Групп перенесено: ${n}. Опубликуйте списки заново — старые сообщения остались в прежней теме` };
  });
}

const connectSchema = z.object({
  tournamentId: uuidField,
  topic: z.string().regex(/^-?\d{1,20}:\d{1,12}$/, 'Выберите тему'),
  purpose: z.enum(['teamlist', 'lobby', 'results']),
  groupId: z.union([uuidField, z.literal('')]).transform((v) => (v === '' ? null : v)),
});

export async function connectTopicAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.binding_connect', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(connectSchema, form, ['tournamentId', 'topic', 'purpose', 'groupId']);
    if (!p.ok) return p.result;
    await connectTopic(user, p.data.tournamentId, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.purpose === 'teamlist' ? 'Тема привязана, список команд публикуется' : 'Тема привязана' };
  });
}

export async function setTeamlistFieldsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('telegram.teamlist_fields', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(z.object({ tournamentId: uuidField, fields: z.enum(['name', 'name_tag', 'name_tag_captain']) }), form, ['tournamentId', 'fields']);
    if (!p.ok) return p.result;
    await setTeamlistFields(user, p.data.tournamentId, p.data.fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Формат строки сохранён — применится при следующем обновлении списка' };
  });
}
