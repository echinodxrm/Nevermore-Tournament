'use server';

import { redirect } from 'next/navigation';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { fontLabelSchema, gridTemplateSchema, idSchema, presetTemplateSchema, saveLayoutSchema, sendImageSchema } from '@/features/templates/templates.schemas';
import { createGridTemplate, createPresetTemplate, deleteFont, deleteTemplate, duplicateTemplate, saveTemplateLayout, uploadFont } from '@/features/templates/templates.service';
import { sendResultsImage } from '@/features/templates/results-image.service';

export async function createGridTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const result = await runAction<string>('templates.create_grid', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(gridTemplateSchema, form, ['title']);
    if (!p.ok) return p.result;
    const file = form.get('file');
    if (!(file instanceof File)) return { ok: false, error: 'Выберите картинку с вашим дизайном (PNG, JPG или WEBP)' };
    const id = await createGridTemplate(user, p.data.title, file, getRequestMeta());
    revalidateEverything();
    return { ok: true, data: id };
  });
  if (result.ok && result.data) redirect(`/panel/templates/${result.data}`);
  return result.ok ? { ok: true } : result;
}

export async function createPresetTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const result = await runAction<string>('templates.create_preset', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(presetTemplateSchema, form, ['title', 'preset', 'accent', 'rows']);
    if (!p.ok) return p.result;
    const id = await createPresetTemplate(user, p.data.title, p.data.preset, p.data.accent, p.data.rows, getRequestMeta());
    revalidateEverything();
    return { ok: true, data: id };
  });
  if (result.ok && result.data) redirect(`/panel/templates/${result.data}`);
  return result.ok ? { ok: true } : result;
}

/** Сохранение из редактора (вызывается из клиента с объектом разметки). */
export async function saveTemplateLayoutAction(input: { id: string; title: string; layout: unknown }): Promise<ActionResult> {
  return runAction('templates.save', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = saveLayoutSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Неверные данные' };
    await saveTemplateLayout(user, parsed.data.id, parsed.data.title, parsed.data.layout, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шаблон сохранён' };
  });
}

export async function duplicateTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const result = await runAction<string>('templates.duplicate', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    const id = await duplicateTemplate(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true, data: id };
  });
  if (result.ok && result.data) redirect(`/panel/templates/${result.data}`);
  return result.ok ? { ok: true } : result;
}

export async function deleteTemplateAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const result = await runAction('templates.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    await deleteTemplate(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true };
  });
  if (result.ok) redirect('/panel/templates?deleted=1');
  return result;
}

export async function uploadFontAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('templates.font_upload', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(fontLabelSchema, form, ['label']);
    if (!p.ok) return p.result;
    const file = form.get('file');
    if (!(file instanceof File)) return { ok: false, error: 'Выберите файл шрифта TTF или OTF' };
    await uploadFont(user, file, p.data.label, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шрифт загружен и проверен: кириллица есть' };
  });
}

export async function deleteFontAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('templates.font_delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    await deleteFont(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Шрифт удалён' };
  });
}

export async function sendResultsImageAction(input: { tournamentId: string; groupId: string; templateId: string; bindingId: string }): Promise<ActionResult> {
  return runAction('results.image_send', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = sendImageSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Выберите шаблон и тему' };
    const r = await sendResultsImage(user, parsed.data.tournamentId, parsed.data.groupId, parsed.data.templateId, parsed.data.bindingId, getRequestMeta());
    revalidateEverything();
    return {
      ok: true,
      message: r.skippedRanks.length ? `Отправлено в очередь бота. Не вошли места: ${r.skippedRanks.join(', ')}` : 'Картинка поставлена в очередь бота',
    };
  });
}
