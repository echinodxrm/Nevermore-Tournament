import type { TeamStats } from '@/features/team-stats/team-stats.calculator';
import { getDict } from '@/lib/i18n/i18n.server';

const TONE = { ok: 'text-ok', warn: 'text-warn', danger: 'text-danger', muted: 'text-muted' } as const;
const RING = { ok: '#3DDC97', warn: '#F5C542', danger: '#FB7185', muted: '#2B2228' } as const;

function Stat({ value, label, gold = false }: { value: string; label: string; gold?: boolean }) {
  return (
    <div className="space-y-1">
      <div className={`font-display text-display-sm font-black leading-none ${gold ? 'text-gold' : ''}`}>{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}

/** Надёжность — кольцо-индикатор; рядом цифры команды по опубликованным играм. */
export function TeamStatsCard({ stats }: { stats: TeamStats }) {
  const r = stats.reliability;
  const pct = r.score ?? 0;
  const C = 2 * Math.PI * 42;
  const t = getDict().stats;
  const dec = (n: number) => String(n).replace('.', t.decimal);
  return (
    <div className="grid gap-6 md:grid-cols-[auto_1fr] md:items-center">
      <div className="flex items-center gap-4">
        <div className="relative h-28 w-28 shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="50" cy="50" r="42" fill="none" stroke="#2B2228" strokeWidth="8" />
            {r.score !== null && (
              <circle cx="50" cy="50" r="42" fill="none" stroke={RING[r.tone]} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(pct / 100) * C} ${C}`} className="nm-fill-ring" />
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`font-display text-3xl font-black leading-none ${TONE[r.tone]}`}>{r.score === null ? '—' : `${r.score}%`}</span>
          </div>
        </div>
        <div className="space-y-1">
          <div className="font-display text-xl font-extrabold">{t.reliability}</div>
          <p className="max-w-[16rem] text-sm leading-snug text-muted">
            {r.score === null ? t.fewGames : t.reliabilityText(r.played, r.played + r.missedGames, r.noShows)}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-5 sm:grid-cols-6">
        <Stat value={String(stats.games)} label={t.games(stats.games)} />
        <Stat value={String(stats.wwcd)} label="WWCD" gold={stats.wwcd > 0} />
        <Stat value={String(stats.top3)} label={t.top3} />
        <Stat value={stats.avgPlace === null ? '—' : dec(stats.avgPlace)} label={t.avgPlace} />
        <Stat value={stats.killsPerGame === null ? '—' : dec(stats.killsPerGame)} label={t.killsPerGame} />
        <Stat value={String(stats.finals)} label={t.finals(stats.finals)} />
      </div>
    </div>
  );
}
