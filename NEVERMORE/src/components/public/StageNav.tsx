'use client';

import { useEffect, useState } from 'react';

/**
 * Липкая навигация по стадиям турнира: подсвечивает стадию, которая сейчас на экране,
 * и плавно прокручивает к выбранной. Нужна, когда стадий несколько и таблицы длинные.
 */
export function StageNav({ stages, label = 'Стадии турнира', liveLabel = 'идёт' }: { stages: Array<{ id: string; name: string; live: boolean }>; label?: string; liveLabel?: string }) {
  const [active, setActive] = useState<string | null>(stages[0]?.id ?? null);
  useEffect(() => {
    const els = stages.map((s) => document.getElementById(`stage-${s.id}`)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActive(visible.target.id.replace('stage-', ''));
      },
      { rootMargin: '-120px 0px -55% 0px' },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [stages]);

  return (
    <nav aria-label={label} className="sticky top-16 z-20 -mx-4 border-b border-white/[0.06] bg-bg/80 px-4 py-2 backdrop-blur-xl md:mx-0 md:rounded-2xl md:border">
      <ol className="nm-fade-x flex gap-1 overflow-x-auto">
        {stages.map((s, i) => {
          const on = s.id === active;
          return (
            <li key={s.id} className="shrink-0">
              <a
                href={`#stage-${s.id}`}
                aria-current={on ? 'location' : undefined}
                className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-semibold transition duration-200 ${on ? 'bg-white text-bg' : 'text-muted hover:bg-white/[0.05] hover:text-white'}`}
              >
                <span className={`font-display text-base font-black ${on ? 'text-bg/50' : 'text-white/30'}`}>{String(i + 1).padStart(2, '0')}</span>
                {s.name}
                {s.live && <span aria-label={liveLabel} className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" />}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
