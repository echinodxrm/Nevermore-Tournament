'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { uiButtonClass, type UiButtonVariant } from '@/components/ui/UiButton';

/** Двухшаговое подтверждение опасного действия (2.8): первое нажатие спрашивает, второе отправляет форму. */
export function UiConfirmSubmit({
  label,
  confirmLabel = 'Точно? Нажмите ещё раз',
  variant = 'danger',
  className = '',
}: {
  label: string;
  confirmLabel?: string;
  variant?: UiButtonVariant;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  const { pending } = useFormStatus();
  if (!armed) {
    return (
      <button type="button" onClick={() => setArmed(true)} className={uiButtonClass(variant, className)}>
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="submit" disabled={pending} className={uiButtonClass(variant, className)} autoFocus>
        {pending ? 'Выполняем…' : confirmLabel}
      </button>
      <button type="button" onClick={() => setArmed(false)} className={uiButtonClass('subtle')}>
        Отмена
      </button>
    </span>
  );
}
