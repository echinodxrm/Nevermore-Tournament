'use client';

import { useState } from 'react';
import { uiButtonClass } from '@/components/ui/UiButton';

export function UiCopyButton({ value, label = 'Скопировать', doneLabel = 'Скопировано' }: { value: string; label?: string; doneLabel?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'error'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('done');
    } catch {
      setState('error');
    }
    setTimeout(() => setState('idle'), 2000);
  }
  return (
    <button type="button" onClick={copy} className={uiButtonClass('ghost')} aria-live="polite">
      {state === 'done' ? doneLabel : state === 'error' ? 'Не удалось — выделите вручную' : label}
    </button>
  );
}
