'use client';

import { UiCard } from '@/components/ui/UiCard';
import { uiButtonClass } from '@/components/ui/UiButton';

export function StateError({ text = 'Не удалось загрузить данные', onRetry, retryLabel = 'Повторить' }: { text?: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <UiCard className="flex flex-col items-center gap-3 px-6 py-12 text-center" as="section">
      <div aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full border border-danger/40 bg-danger/10 font-display text-2xl font-black text-danger">
        !
      </div>
      <p role="alert" className="max-w-md text-sm text-white">
        {text}
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={uiButtonClass('ghost')}>
          {retryLabel}
        </button>
      )}
    </UiCard>
  );
}
