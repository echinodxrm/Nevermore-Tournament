'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { uuidField } from '@/lib/form-fields.schemas';
import { importFromScreenshot, importFromTable, type ImportPreview } from '@/features/import/results-import.service';

const refSchema = z.object({ tournamentId: uuidField, groupId: uuidField, matchId: uuidField });

function refs(form: FormData) {
  return refSchema.safeParse({ tournamentId: form.get('tournamentId'), groupId: form.get('groupId'), matchId: form.get('matchId') });
}

function fileFrom(form: FormData, key: string): File | null {
  const v = form.get(key);
  return v instanceof File && v.size > 0 ? v : null;
}

/** Таблица: .csv / .xlsx или текст, вставленный из Google Таблиц и Excel. */
export async function importTableAction(form: FormData): Promise<ActionResult<ImportPreview>> {
  return runAction<ImportPreview>('results.import_table', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const r = refs(form);
    if (!r.success) return { ok: false, error: 'Неверный запрос' };
    const text = form.get('text');
    const sheetUrl = form.get('sheetUrl');
    const preview = await importFromTable(user, { ...r.data, file: fileFrom(form, 'file'), text: typeof text === 'string' ? text : null, sheetUrl: typeof sheetUrl === 'string' ? sheetUrl.slice(0, 500) : null });
    return { ok: true, data: preview };
  });
}

export async function importScreenshotAction(form: FormData): Promise<ActionResult<ImportPreview>> {
  return runAction<ImportPreview>('results.import_screenshot', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const r = refs(form);
    if (!r.success) return { ok: false, error: 'Неверный запрос' };
    const file = fileFrom(form, 'file');
    if (!file) return { ok: false, error: 'Выберите скриншот' };
    const preview = await importFromScreenshot(user, { ...r.data, file }, getRequestMeta());
    return { ok: true, data: preview };
  });
}
