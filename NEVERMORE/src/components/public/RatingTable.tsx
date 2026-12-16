import Link from 'next/link';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { formatPoints } from '@/lib/helpers.format';

export type RatingTableRow = { key: string; rank: number; name: string; tag: string; slug: string | null; logoUrl: string | null; points: number; kills: number; games: number; wwcd: number };

const PODIUM: Record<number, { bar: string; rank: string; row: string }> = {
  1: { bar: 'bg-gold', rank: 'text-gold', row: 'bg-gradient-to-r from-gold/[0.10] via-gold/[0.03] to-transparent' },
  2: { bar: 'bg-[#C9CED6]', rank: 'text-[#DDE1E7]', row: 'bg-white/[0.025]' },
  3: { bar: 'bg-[#C98A5A]', rank: 'text-[#E0A77E]', row: 'bg-white/[0.015]' },
};

/** Таблица рейтинга: место, команда, очки (главная цифра), киллы, игры, WWCD. */
export function RatingTable({ rows, caption, labels }: { rows: RatingTableRow[]; caption: string; labels: { team: string; points: string; kills: string; games: string } }) {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-black/20">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-left text-xs font-semibold text-muted">
            <th scope="col" className="w-14 border-b border-line px-3 py-3 text-center">#</th>
            <th scope="col" className="border-b border-line px-2 py-3">{labels.team}</th>
            <th scope="col" className="hidden w-20 border-b border-line px-2 py-3 text-center sm:table-cell">{labels.games}</th>
            <th scope="col" className="w-16 border-b border-line px-2 py-3 text-center" title="WWCD">🍗</th>
            <th scope="col" className="w-20 border-b border-line px-2 py-3 text-center">{labels.kills}</th>
            <th scope="col" className="w-24 border-b border-line px-3 py-3 text-right">{labels.points}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const podium = PODIUM[r.rank];
            return (
              <tr key={r.key} className={`nm-row-in ${podium?.row ?? ''}`} style={{ ['--i' as string]: Math.min(i, 20) }}>
                <td className="relative border-b border-white/[0.04] px-3 py-3 text-center">
                  {podium && <span aria-hidden className={`absolute inset-y-2 left-0 w-1 rounded-r ${podium.bar}`} />}
                  <span className={`font-display text-2xl font-black tabular-nums ${podium?.rank ?? 'text-white/60'}`}>{r.rank}</span>
                </td>
                <td className="border-b border-white/[0.04] px-2 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <TeamAvatar tag={r.tag} logoUrl={r.logoUrl} size={36} />
                    <div className="min-w-0">
                      {r.slug ? (
                        <Link href={`/teams/${r.slug}`} className="block truncate font-semibold hover:text-accent-text">
                          {r.name}
                        </Link>
                      ) : (
                        <span className="block truncate font-semibold">{r.name}</span>
                      )}
                      <span className="text-xs text-muted">{r.tag}</span>
                    </div>
                  </div>
                </td>
                <td className="hidden border-b border-white/[0.04] px-2 py-3 text-center tabular-nums text-white/70 sm:table-cell">{r.games}</td>
                <td className={`border-b border-white/[0.04] px-2 py-3 text-center font-semibold tabular-nums ${r.wwcd > 0 ? 'text-gold' : 'text-white/30'}`}>{r.wwcd}</td>
                <td className="border-b border-white/[0.04] px-2 py-3 text-center tabular-nums text-white/80">{r.kills}</td>
                <td className="border-b border-white/[0.04] px-3 py-3 text-right font-display text-2xl font-black tabular-nums">{formatPoints(r.points)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
