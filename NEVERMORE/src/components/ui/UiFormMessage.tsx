import type { ActionResult } from '@/lib/action-result.types';

/**
 * Итог действия формы. Ошибки полей показываются списком под формой (с подписью поля),
 * служебные ключи (начинаются с «_») не выводятся.
 */
export function UiFormMessage({ state, fieldLabels }: { state: ActionResult<unknown> | null; fieldLabels?: Record<string, string> }) {
  if (!state) return null;
  if (state.ok) {
    return state.message ? (
      <p role="status" className="flex animate-slide-down items-start gap-2 rounded-xl border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
        <span aria-hidden className="mt-px">✓</span>
        <span>{state.message}</span>
      </p>
    ) : null;
  }
  const fields = Object.entries(state.fieldErrors ?? {}).filter(([key]) => !key.startsWith('_'));
  return (
    <div role="alert" className="animate-slide-down space-y-1 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
      <p>{state.error}</p>
      {fields.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs">
          {fields.map(([key, message]) => (
            <li key={key}>
              {fieldLabels?.[key] ? `${fieldLabels[key]}: ` : ''}
              {message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
