'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { headerLabelSchema, headerPickSchema, headerPurgeSchema, headerRefSchema, headerRenameSchema } from '@/features/media/media.schemas';
import { deleteHeader, purgeUnusedHeaders, renameHeader, setTournamentHeader, uploadHeader } from '@/features/media/media-library.service';

export async function uploadHeaderAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('media.upload', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(headerLabelSchema, form, ['label']);
    if (!p.ok) return p.result;
    const file = form.get('file');
    if (!(file instanceof File)) return { ok: false, error: 'Выберите файл PNG, JPG или WEBP' };
    await uploadHeader(user, file, p.data.label, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шапка добавлена в библиотеку' };
  });
}

export async function renameHeaderAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('media.rename', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(headerRenameSchema, form, ['assetId', 'label']);
    if (!p.ok) return p.result;
    await renameHeader(user, p.data.assetId, p.data.label, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Подпись сохранена' };
  });
}

export async function pickTournamentHeaderAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('media.pick', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(headerPickSchema, form, ['tournamentId', 'assetId']);
    if (!p.ok) return p.result;
    await setTournamentHeader(user, p.data.tournamentId, p.data.assetId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шапка турнира обновлена' };
  });
}

export async function deleteHeaderAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('media.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(headerRefSchema, form, ['assetId']);
    if (!p.ok) return p.result;
    await deleteHeader(user, p.data.assetId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шапка удалена с сервера' };
  });
}

export async function purgeHeadersAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('media.purge', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(headerPurgeSchema, form, ['olderThanDays']);
    if (!p.ok) return p.result;
    const n = await purgeUnusedHeaders(user, p.data.olderThanDays, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: n === 0 ? 'Нечего удалять: все подходящие шапки используются' : `Удалено неиспользуемых шапок: ${n}` };
  });
}
