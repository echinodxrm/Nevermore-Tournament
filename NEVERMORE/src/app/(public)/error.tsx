'use client';

import { StateError } from '@/components/states/StateError';
import { DICTIONARIES } from '@/lib/i18n/dictionaries';

export default function PublicError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // Язык страницы известен по <html lang>: его выставил сервер
  const lang = typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ru';
  return <StateError text={DICTIONARIES[lang].common.loadError} retryLabel={lang === 'en' ? 'Try again' : 'Повторить'} onRetry={reset} />;
}
