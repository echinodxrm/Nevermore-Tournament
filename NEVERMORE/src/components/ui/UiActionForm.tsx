'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useFormState } from 'react-dom';
import { UiFormMessage } from '@/components/ui/UiFormMessage';
import { UiSubmitButton } from '@/components/ui/UiSubmitButton';
import { UiConfirmSubmit } from '@/components/ui/UiConfirmSubmit';
import type { UiButtonVariant } from '@/components/ui/UiButton';
import type { ActionResult } from '@/lib/action-result.types';

type FormAction = (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;

/**
 * Обёртка над серверным действием: состояние, сообщение об итоге, кнопка с ожиданием.
 * Поля передаются детьми (могут рендериться на сервере). Опасные действия — confirm: двухшаговая кнопка.
 * Файлы (input type="file") отправляются сами: для формы с функцией-действием React выставляет multipart.
 */
export function UiActionForm({
  action,
  children,
  submitLabel,
  pendingText = 'Сохраняем…',
  variant = 'primary',
  confirmLabel,
  resetOnSuccess = false,
  fieldLabels,
  className = 'space-y-4',
  submitClassName = '',
}: {
  action: FormAction;
  children?: ReactNode;
  submitLabel: string;
  pendingText?: string;
  variant?: UiButtonVariant;
  /** Если задан — кнопка двухшаговая (2.8: подтверждение опасных действий). */
  confirmLabel?: string;
  resetOnSuccess?: boolean;
  fieldLabels?: Record<string, string>;
  className?: string;
  submitClassName?: string;
}) {
  const [state, formAction] = useFormState(action, null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state?.ok) formRef.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={formRef} action={formAction} className={className}>
      {children}
      <UiFormMessage state={state} fieldLabels={fieldLabels} />
      {confirmLabel ? (
        <UiConfirmSubmit label={submitLabel} confirmLabel={confirmLabel} variant={variant} className={submitClassName} />
      ) : (
        <UiSubmitButton variant={variant} pendingText={pendingText} className={submitClassName}>
          {submitLabel}
        </UiSubmitButton>
      )}
    </form>
  );
}
