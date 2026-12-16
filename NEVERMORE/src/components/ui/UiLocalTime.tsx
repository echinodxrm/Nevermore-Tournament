'use client';

import { useEffect, useState } from 'react';
import { localTimeHint } from '@/lib/helpers.format';
import { readTimeZone, TZ_EVENT } from '@/lib/timezone.client';

/**
 * Местное время рядом с МСК. Сервер всегда рендерит МСК; часовой пояс браузера известен
 * только на клиенте, поэтому подсказка появляется после загрузки (без рассинхрона разметки).
 */
export function UiLocalTime({ iso, className = 'text-xs text-hi', locale = 'ru' }: { iso: string; className?: string; locale?: 'ru' | 'en' }) {
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    const update = () => {
      try {
        setHint(localTimeHint(iso, readTimeZone(), locale));
      } catch {
        setHint(null);
      }
    };
    update();
    // Пояс выбран в подвале сайта — подсказки обновляются сразу
    window.addEventListener(TZ_EVENT, update);
    return () => window.removeEventListener(TZ_EVENT, update);
  }, [iso, locale]);
  if (!hint) return null;
  return <span className={className}>{hint}</span>;
}
