'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { setLocaleAction } from '@/lib/i18n/locale.actions';
import type { Locale } from '@/lib/i18n/dictionaries';

/** RU / EN для публичных страниц. Выбор хранится в cookie, страница перерисовывается на сервере. */
export function LanguageSwitch({ locale, label }: { locale: Locale; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label={label} className={`inline-flex rounded-lg bg-white/[0.04] p-0.5 ring-1 ring-inset ring-line ${pending ? 'opacity-60' : ''}`}>
      {(['ru', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={locale === l}
          disabled={pending}
          onClick={() =>
            start(async () => {
              await setLocaleAction(l);
              router.refresh();
            })
          }
          className={`min-h-8 rounded-md px-2.5 text-xs font-bold uppercase transition ${locale === l ? 'bg-white/10 text-white' : 'text-muted hover:text-white'}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
