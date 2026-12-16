import type { GroupStatus, StageStatus } from '@/features/stages/stages.types';

/** Значок статуса группы: открыт набор, подтверждение, готова, идёт (пульс), сыграна (замок). */
const GROUP: Record<GroupStatus, { label: string; tone: string; path: string }> = {
  draft: { label: 'Черновик', tone: 'text-muted', path: 'M12 6v6l4 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
  collecting: { label: 'Идёт набор', tone: 'text-ok', path: 'M7 11V7a5 5 0 0 1 9.9-1M5 11h14v10H5z' },
  confirming: { label: 'Подтверждение', tone: 'text-warn', path: 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9' },
  ready: { label: 'Готова', tone: 'text-ok', path: 'M5 12.5l4.5 4.5L19 7.5' },
  running: { label: 'Идёт', tone: 'text-accent-text', path: '' },
  finished: { label: 'Сыграна', tone: 'text-muted', path: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z' },
};

export function GroupStatusGlyph({ status }: { status: GroupStatus }) {
  const g = GROUP[status];
  if (status === 'running') {
    return (
      <span title={g.label} aria-label={g.label} className="grid h-8 w-8 place-items-center">
        <span className="nm-live h-2.5 w-2.5 rounded-full bg-accent" />
      </span>
    );
  }
  return (
    <span title={g.label} aria-label={g.label} className={`grid h-8 w-8 place-items-center ${g.tone}`}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={g.path} />
      </svg>
    </span>
  );
}

/** Подпись стадии на обложке: что сейчас происходит и что требует внимания. */
export function stagePill(status: StageStatus, groups: number, unscheduled: number): { text: string; tone: 'ok' | 'warn' | 'live' | 'muted' } {
  if (status === 'running') return { text: 'Идёт', tone: 'live' };
  if (status === 'finished') return { text: 'Завершена', tone: 'muted' };
  if (groups === 0 || unscheduled > 0) return { text: 'Требует настройки', tone: 'warn' };
  if (status === 'confirmation') return { text: 'Подтверждение участия', tone: 'warn' };
  return { text: 'Принимает заявки', tone: 'ok' };
}

export function StagePill({ text, tone }: { text: string; tone: 'ok' | 'warn' | 'live' | 'muted' }) {
  const cls = {
    ok: 'border-ok/40 bg-ok/15 text-ok',
    warn: 'border-warn/40 bg-warn/15 text-warn',
    live: 'border-accent/50 bg-accent/20 text-white',
    muted: 'border-white/15 bg-black/40 text-white/80',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold backdrop-blur-md ${cls}`}>
      {tone === 'live' ? <span aria-hidden className="nm-live h-2 w-2 rounded-full bg-accent" /> : <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}
      {text}
    </span>
  );
}
