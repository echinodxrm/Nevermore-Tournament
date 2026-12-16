'use client';

import { useEffect, useState } from 'react';
import { getDictionary, type Locale } from '@/lib/i18n/dictionaries';

/**
 * Отсчёт до старта игры. Сервер рендерит пустое место нужной ширины (часы клиента и сервера
 * могут расходиться — так нет рассинхрона разметки), дальше тикает раз в секунду.
 * Цифры, которые изменились, «съезжают» сверху (keyed по значению).
 */
function parts(ms: number): { d: number; h: number; m: number; s: number } {
  const t = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}

const two = (n: number) => String(n).padStart(2, '0');

function Cell({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex flex-col items-center">
      <span className="relative block overflow-hidden rounded-lg bg-black/40 px-2 py-1 ring-1 ring-inset ring-white/10">
        <span key={value} className="block animate-tick font-display text-3xl font-extrabold tabular-nums leading-none md:text-4xl">
          {value}
        </span>
      </span>
      <span className="mt-1 text-[11px] text-muted">{label}</span>
    </span>
  );
}

export function Countdown({ iso, live = false, locale = 'ru' }: { iso: string; live?: boolean; locale?: Locale }) {
  const t = getDictionary(locale).countdown;
  const target = new Date(iso).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (now === null) return <div className="h-[62px] md:h-[70px]" aria-hidden />;
  const left = target - now;
  if (live || left <= 0) {
    return (
      <p className="flex h-[62px] items-center gap-2 font-display text-2xl font-bold text-accent-text md:h-[70px]" role="status">
        <span aria-hidden className="relative flex h-2.5 w-2.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-accent" />
          <span className="relative h-2.5 w-2.5 rounded-full bg-accent" />
        </span>
        {t.live}
      </p>
    );
  }
  const p = parts(left);
  const label = t.label(p.d, p.h, p.m);
  return (
    <div className="flex items-start gap-1.5" role="timer" aria-label={label}>
      {p.d > 0 && (
        <>
          <Cell value={String(p.d)} label={t.d} />
          <span aria-hidden className="pt-1 font-display text-3xl text-white/30 md:text-4xl">:</span>
        </>
      )}
      <Cell value={two(p.h)} label={t.h} />
      <span aria-hidden className="pt-1 font-display text-3xl text-white/30 md:text-4xl">:</span>
      <Cell value={two(p.m)} label={t.m} />
      <span aria-hidden className="pt-1 font-display text-3xl text-white/30 md:text-4xl">:</span>
      <Cell value={two(p.s)} label={t.s} />
    </div>
  );
}
