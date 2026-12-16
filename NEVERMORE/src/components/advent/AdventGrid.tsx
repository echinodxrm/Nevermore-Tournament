'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { UiCopyButton } from '@/components/ui/UiCopyButton';
import { openAdventDayAction } from '@/features/advent/advent.actions';
import { dayCellStatus, type AdventDayState, type OpenResult } from '@/features/advent/advent.types';

/**
 * Сетка дней в виде ящиков аирдропа. «Жирный» день — с красной дымовой шашкой, как у
 * настоящего аирдропа. Открытие — серверное действие; результат показывается под сеткой.
 */
const CELL: Record<string, string> = {
  opened: 'border-ok/40 bg-ok/10 text-ok',
  today: 'border-accent bg-accent/15 text-white shadow-glow',
  available: 'border-hi/50 bg-raised text-white hover:border-accent',
  locked: 'border-line bg-bg/40 text-muted/60',
  missed: 'border-line bg-bg/40 text-muted/40 line-through',
};

function Crate({ fat }: { fat: boolean }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="h-7 w-7">
      {fat && <path d="M16 2c3 2 1 4 3 6s4 1 3 4" fill="none" stroke="#FF4D55" strokeWidth="2" strokeLinecap="round" opacity="0.9" />}
      <rect x="5" y="12" width="22" height="16" rx="2" fill="currentColor" opacity="0.25" />
      <rect x="5" y="12" width="22" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5 18h22M16 12v16" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function AdventGrid({ days, today, catchUpDays, canOpen }: { days: AdventDayState[]; today: number; catchUpDays: number; canOpen: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyDay, setBusyDay] = useState<number | null>(null);
  const [result, setResult] = useState<OpenResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  function open(day: number) {
    setBusyDay(day);
    setError(null);
    startTransition(async () => {
      const res = await openAdventDayAction({ day });
      setBusyDay(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.data) setResult(res.data);
      if (res.data?.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <ol className="grid grid-cols-4 gap-2 sm:grid-cols-7" aria-label="Дни адвента">
        {days.map((d) => {
          const status = dayCellStatus(d, today, catchUpDays);
          const clickable = canOpen && (status === 'today' || status === 'available') && d.configured;
          const label =
            status === 'opened'
              ? `День ${d.day}: открыт${d.title ? `, ${d.title}` : ''}`
              : status === 'locked'
                ? `День ${d.day}: закрыт`
                : status === 'missed'
                  ? `День ${d.day}: пропущен`
                  : `День ${d.day}: открыть${d.isFat ? ' (особый)' : ''}`;
          const inner = (
            <>
              <span className="text-xs font-bold tabular-nums">{d.day}</span>
              {status === 'opened' ? <span aria-hidden className="text-lg">✓</span> : <Crate fat={d.isFat} />}
              {d.isFat && status !== 'opened' && <span className="sr-only">особый день</span>}
            </>
          );
          return (
            <li key={d.day}>
              {clickable ? (
                <button
                  type="button"
                  onClick={() => open(d.day)}
                  disabled={pending}
                  aria-label={label}
                  className={`flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-2xl border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${CELL[status]} ${busyDay === d.day ? 'animate-pulse' : ''}`}
                >
                  {inner}
                </button>
              ) : (
                <div aria-label={label} className={`flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-2xl border ${CELL[status]}`}>
                  {inner}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {error && <p role="alert" className="rounded-2xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">{error}</p>}

      {result && (
        <section aria-live="polite" className={`rounded-card border p-5 ${result.ok ? 'border-accent/50 bg-accent/10' : 'border-warn/40 bg-warn/10'}`}>
          {result.ok ? (
            <div className="space-y-3">
              <div className="text-sm text-muted">День {result.day}</div>
              <h3 className="text-2xl font-black">{result.title ?? 'Подарок дня'}</h3>
              {result.description && <p className="text-sm text-muted">{result.description}</p>}
              <ul className="flex flex-wrap gap-2 text-sm font-semibold">
                {result.points > 0 && <li className="rounded-full bg-raised px-3 py-1">+{result.points} очков</li>}
                {result.tickets > 0 && <li className="rounded-full bg-raised px-3 py-1">+{result.tickets} 🎟 на розыгрыш</li>}
                {result.badge && (
                  <li className="rounded-full bg-raised px-3 py-1">
                    {result.badge.emoji} {result.badge.title}
                  </li>
                )}
              </ul>
              {result.promoCode && (
                <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-bg/60 p-3">
                  <code className="text-lg font-bold tracking-wider text-hi">{result.promoCode}</code>
                  <UiCopyButton value={result.promoCode} label="Скопировать код" />
                </div>
              )}
              {result.promoMissing && <p className="text-sm text-warn">Промокоды этого дня закончились — очки и билеты начислены.</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="font-semibold">{result.message}</p>
              {result.chats && result.chats.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {result.chats.map((c) => (
                    <li key={c.chat_id}>
                      <a href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-2xl border border-line px-4 text-sm font-semibold hover:border-accent">
                        Подписаться: {c.title}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
