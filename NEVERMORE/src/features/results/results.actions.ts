'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { manualOrderSchema, publishGameSchema, rollbackSchema, saveResultsSchema } from '@/features/results/results.schemas';
import { rollbackGameResults, saveGameResults, setGamePublished, setManualOrder } from '@/features/results/results.service';
import type { RowErrors } from '@/features/results/results.validation';
import { afterPublishChange } from '@/features/results/results-autopost.service';
import { markImportApplied } from '@/features/import/results-import.service';

export type SaveResultsResponse =
  | { ok: true; revision: number; message: string }
  | { ok: false; error: string; rowErrors?: RowErrors };

/** Сохранение игры из редактора результатов (JSON от клиента, проверяется zod и сервером БД). */
export async function saveGameResultsAction(input: unknown): Promise<SaveResultsResponse> {
  const outcome = await runAction<{ revision: number; rowErrors?: RowErrors }>('results.save', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = saveResultsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Неверный формат данных' };
    const { tournamentId, groupId, importId, ...rest } = parsed.data;
    const r = await saveGameResults(user, tournamentId, groupId, rest, getRequestMeta());
    if (!r.ok) return { ok: false, error: r.formError ?? 'Проверьте строки', fieldErrors: { _rows: JSON.stringify(r.rowErrors) } };
    if (importId) await markImportApplied(importId, rest.matchId);
    revalidateEverything();
    return {
      ok: true,
      data: { revision: r.revision },
      message: r.afterFinal ? `Сохранено (ревизия ${r.revision}). Игра уже опубликована — опубликуйте исправление, чтобы его увидели зрители` : `Сохранено, ревизия ${r.revision}`,
    };
  });
  if (outcome.ok) return { ok: true, revision: outcome.data?.revision ?? 0, message: outcome.message ?? 'Сохранено' };
  let rowErrors: RowErrors | undefined;
  const raw = outcome.fieldErrors?._rows;
  if (raw) {
    try {
      rowErrors = JSON.parse(raw) as RowErrors;
    } catch {
      rowErrors = undefined;
    }
  }
  return { ok: false, error: outcome.error, rowErrors };
}

export async function rollbackResultsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('results.rollback', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(rollbackSchema, form, ['tournamentId', 'groupId', 'matchId', 'revision', 'expectedRevision']);
    if (!p.ok) return p.result;
    const { tournamentId, groupId, ...rest } = p.data;
    const revision = await rollbackGameResults(user, tournamentId, groupId, rest, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Откат выполнен: ревизия ${rest.revision} сохранена как ${revision}` };
  });
}

export async function publishGameAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('results.publish', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(publishGameSchema, form, ['tournamentId', 'groupId', 'matchId', 'publish', 'revision']);
    if (!p.ok) return p.result;
    const { tournamentId, groupId, ...rest } = p.data;
    await setGamePublished(user, tournamentId, groupId, rest, getRequestMeta());
    const posted = await afterPublishChange(user, tournamentId, groupId, rest.matchId, rest.publish);
    revalidateEverything();
    if (!rest.publish) return { ok: true, message: 'Публикация снята: игра скрыта из публичной таблицы' };
    return {
      ok: true,
      message: posted === 'skipped' ? 'Игра опубликована: зрители видят её в таблице на сайте' : 'Игра опубликована, бот отправит итоги в тему «Результаты»',
    };
  });
}

export async function setManualOrderAction(input: { tournamentId: string; groupId: string; order: string[] }): Promise<ActionResult> {
  return runAction('results.manual_order', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = manualOrderSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    await setManualOrder(user, parsed.data.tournamentId, parsed.data.groupId, parsed.data.order, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Решение судьи сохранено' };
  });
}
