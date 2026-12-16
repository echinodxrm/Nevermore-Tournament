'use client';

import { useFormStatus } from 'react-dom';
import type { ReactNode } from 'react';
import { uiButtonClass, type UiButtonVariant } from '@/components/ui/UiButton';

export function UiSubmitButton({
  children,
  pendingText = 'Сохраняем…',
  variant = 'primary',
  className = '',
}: {
  children: ReactNode;
  pendingText?: string;
  variant?: UiButtonVariant;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={uiButtonClass(variant, className)}>
      {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {pending ? pendingText : children}
    </button>
  );
}
