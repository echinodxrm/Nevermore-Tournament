import Link from 'next/link';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { formatPoints } from '@/lib/helpers.format';
import { getDict } from '@/lib/i18n/i18n.server';

export type StandingsTableRow = {
  key: string;
  rank: number;
  team: { name: string; tag: string; logoUrl: string | null; href?: string | null };
  games: number;
  wwcd: number;
  placementPoints: number;
  elimPoints: number;
  kills: number;
  total: number;
  tieUnresolved?: boolean;
  former?: boolean;
  /** Прогноз к концу стадии (stage-forecast.calculator); колонка появляется, если он есть хотя бы у одной строки */
  projected?: number | null;
};

/** Цвет места: золото — лидер («chicken dinner»), серебро и бронза — 2-е и 3-е. */
const PODIUM: Record<number, { bar: string; rank: string; row: string }> = {
  1: { bar: 'bg-gold', rank: 'text-gold', row: 'bg-gradient-to-r from-gold/[0.10] via-gold/[0.03] to-transparent' },
  2: { bar: 'bg-[#C9CED6]', rank: 'text-[#DDE1E7]', row: 'bg-white/[0.025]' },
  3: { bar: 'bg-[#C98A5A]', rank: 'text-[#E0A77E]', row: 'bg-white/[0.015]' },
};

/**
 * Итоговая таблица в стиле графики трансляций: RANK · TEAM · WWCD · PLACE · ELIMS · TOTAL (5C).
 * Строки появляются по очереди (один раз), команда закреплена слева при горизонтальной прокрутке.
 * Общая для панели и сайта.
 */
export function StandingsTable({ rows, caption, showTies = false }: { rows: StandingsTableRow[]; caption: string; showTies?: boolean }) {
  const withForecast = rows.some((r) => typeof r.projected === 'number');
  const anyGames = rows.some((r) => r.games > 0);
  const d = getDict();
  const t = d.standings;
  return (
    <div className="overflow-hidden rounded-card border border-line bg-black/20">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="text-left text-xs font-semibold text-muted">
              <th scope="col" className="w-14 border-b border-line bg-raised/60 px-3 py-2.5 text-center">
                #
              </th>
              <th scope="col" className="sticky left-0 z-10 border-b border-line bg-[#191419] px-3 py-2.5 md:static md:bg-raised/60">
                {t.team}
              </th>
              <th scope="col" className="border-b border-line bg-raised/60 px-3 py-2.5 text-right" title={t.wwcdTitle}>
                WWCD
              </th>
              <th scope="col" className="border-b border-line bg-raised/60 px-3 py-2.5 text-right" title={t.placeTitle}>
                {t.place}
              </th>
              <th scope="col" className="border-b border-line bg-raised/60 px-3 py-2.5 text-right" title={t.killsTitle}>
                {t.kills}
              </th>
              <th scope="col" className="border-b border-line bg-raised/60 px-4 py-2.5 text-right text-white" title={t.totalTitle}>
                {t.total}
              </th>
              {withForecast && (
                <th scope="col" className="border-b border-line bg-raised/60 px-3 py-2.5 text-right text-hi" title={t.forecastTitle}>
                  {t.forecast}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const podium = anyGames && r.games > 0 ? PODIUM[r.rank] : undefined;
              const name = (
                <>
                  <span className="text-white/55">{r.team.tag}</span> <span className="font-semibold">{r.team.name}</span>
                </>
              );
              return (
                <tr key={r.key} className={`nm-row-in group ${podium?.row ?? ''} ${r.former ? 'opacity-60' : ''}`} style={{ ['--i' as string]: Math.min(i, 20) }}>
                  <td className="relative border-b border-line/50 px-3 py-2.5 text-center">
                    {podium && <span aria-hidden className={`absolute inset-y-1.5 left-0 w-[3px] rounded-r ${podium.bar}`} />}
                    <span className={`font-display text-2xl font-black leading-none ${podium?.rank ?? 'text-white/70'}`}>{r.rank}</span>
                  </td>
                  <td className="sticky left-0 z-10 border-b border-line/50 bg-[#110e12] px-3 py-2.5 transition-colors group-hover:bg-[#171217] md:static md:bg-transparent md:group-hover:bg-white/[0.02]">
                    <div className="flex items-center gap-3">
                      <TeamAvatar tag={r.team.tag} logoUrl={r.team.logoUrl} size={34} />
                      <div className="min-w-0">
                        {r.team.href ? (
                          <Link href={r.team.href} className="block max-w-[14rem] truncate transition-colors hover:text-accent-text sm:max-w-xs">
                            {name}
                          </Link>
                        ) : (
                          <span className="block max-w-[14rem] truncate sm:max-w-xs">{name}</span>
                        )}
                        <span className="text-xs text-muted">
                          {d.common.games(r.games)}, {d.common.kills(r.kills)}
                          {r.former ? t.replaced : ''}
                          {showTies && r.tieUnresolved && <span className="text-warn">{t.tie}</span>}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="border-b border-line/50 px-3 py-2.5 text-right">
                    {r.wwcd > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-gold/10 px-1.5 py-0.5 font-semibold text-gold" title={t.wins}>
                        {r.wwcd}
                      </span>
                    ) : (
                      <span className="text-white/35">0</span>
                    )}
                  </td>
                  <td className="border-b border-line/50 px-3 py-2.5 text-right text-white/80">{formatPoints(r.placementPoints)}</td>
                  <td className="border-b border-line/50 px-3 py-2.5 text-right text-white/80">{formatPoints(r.elimPoints)}</td>
                  <td className="border-b border-line/50 px-4 py-2.5 text-right">
                    <span className={`font-display text-2xl font-black leading-none ${podium?.rank === 'text-gold' ? 'text-gold' : ''}`}>{formatPoints(r.total)}</span>
                  </td>
                  {withForecast && (
                    <td className="border-b border-line/50 px-3 py-2.5 text-right text-hi">
                      {typeof r.projected === 'number' ? <span title={t.forecastTitle}>≈{formatPoints(r.projected)}</span> : '—'}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
