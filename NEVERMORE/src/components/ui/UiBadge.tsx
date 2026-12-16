import type { ReactNode } from 'react';

const TONES = {
  accent: 'bg-accent/15 text-accent-text ring-1 ring-inset ring-accent/40',
  muted: 'bg-white/[0.04] text-muted ring-1 ring-inset ring-line',
  ok: 'bg-ok/10 text-ok ring-1 ring-inset ring-ok/30',
  warn: 'bg-warn/10 text-warn ring-1 ring-inset ring-warn/30',
  danger: 'bg-danger/10 text-danger ring-1 ring-inset ring-danger/30',
  hi: 'bg-hi/[0.06] text-hi ring-1 ring-inset ring-hi/25',
  gold: 'bg-gold/10 text-gold ring-1 ring-inset ring-gold/35',
};

export type UiBadgeTone = keyof typeof TONES;

/** Метка статуса. dot — «в эфире»: точка с расходящимся кольцом. */
export function UiBadge({ children, tone = 'muted', dot = false }: { children: ReactNode; tone?: UiBadgeTone; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-semibold leading-none ${TONES[tone]}`}>
      {dot && (
        <span aria-hidden className="relative flex h-1.5 w-1.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-current" />
          <span className="relative h-1.5 w-1.5 rounded-full bg-current" />
        </span>
      )}
      {children}
    </span>
  );
}
