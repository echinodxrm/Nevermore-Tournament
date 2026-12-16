/** Результат серверного действия для форм (useFormState): без исключений в интерфейс. */
export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export const initialActionResult: ActionResult<never> | null = null;
