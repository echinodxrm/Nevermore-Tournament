import 'server-only';
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import type { z, ZodError, ZodTypeAny } from 'zod';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import type { ActionResult } from '@/lib/action-result.types';
import { clearPublicCache } from '@/lib/public-cache.server';

export function zodFieldErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

function isNextControlFlow(error: unknown): boolean {
  // redirect()/notFound() бросают служебные ошибки с digest NEXT_*: их нельзя перехватывать
  return typeof error === 'object' && error !== null && 'digest' in error &&
    typeof (error as { digest: unknown }).digest === 'string' &&
    (error as { digest: string }).digest.startsWith('NEXT_');
}

/** Единая обработка ошибок серверных действий: пользователь видит понятный текст, детали — в логах. */
export async function runAction<T>(name: string, fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (isNextControlFlow(error)) throw error;
    if (error instanceof AppError && error.code !== 'internal') return { ok: false, error: error.userMessage, fieldErrors: error.fieldErrors };
    // Код ошибки виден пользователю и записан в лог: по нему находится точная причина
    const ref = randomBytes(4).toString('hex');
    logger.error('action.failed', { action: name, ref, error });
    return { ok: false, error: `Что-то пошло не так. Попробуйте ещё раз. Код ошибки: ${ref}` };
  }
}

export function formToObject(form: FormData, keys: readonly string[]): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const key of keys) {
    const value = form.get(key);
    out[key] = typeof value === 'string' ? value : undefined;
  }
  return out;
}

/** Разбор формы по схеме zod: при ошибке — готовый ответ с подсветкой полей. */
export function parseForm<S extends ZodTypeAny>(
  schema: S,
  form: FormData,
  keys: readonly string[],
): { ok: true; data: z.output<S> } | { ok: false; result: { ok: false; error: string; fieldErrors: Record<string, string> } } {
  const parsed = schema.safeParse(formToObject(form, keys));
  if (parsed.success) return { ok: true, data: parsed.data as z.output<S> };
  return { ok: false, result: { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) } };
}

/** После любого изменения: панель и публичные страницы перечитывают данные (страницы динамические). */
export function revalidateEverything(): void {
  clearPublicCache();
  revalidatePath('/', 'layout');
}
