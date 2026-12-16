import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { StateEmpty } from '@/components/states/StateEmpty';
import { getPublicTeam } from '@/features/public/public-data.service';
import { getTeamStatsBySlug } from '@/features/team-stats/team-stats.service';
import { TeamStatsCard } from '@/components/public/TeamStatsCard';
import { getTeamRatingRankBySlug } from '@/features/rating/rating.service';
import { getDict } from '@/lib/i18n/i18n.server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const data = await getPublicTeam(params.slug);
  return { title: data ? `${data.team.name} [${data.team.tag}]` : getDict().teams.notFound };
}

export default async function TeamPage({ params }: { params: { slug: string } }) {
  const data = await getPublicTeam(params.slug);
  if (!data) notFound();
  const { team, history } = data;
  const [stats, rating] = await Promise.all([getTeamStatsBySlug(params.slug).catch(() => null), getTeamRatingRankBySlug(params.slug).catch(() => null)]);
  const tournaments = new Set(history.map((h) => h.tournamentSlug)).size;
  const d = getDict();
  return (
    <div className="space-y-10">
      <section className="nm-edge relative isolate overflow-hidden rounded-[28px] p-6 shadow-lift md:p-10">
        <div aria-hidden className="absolute -right-20 -top-24 -z-10 h-72 w-72 rounded-full bg-accent/20 blur-[90px]" />
        <div aria-hidden className="absolute inset-0 -z-10 opacity-30 [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:40px_40px] [mask-image:linear-gradient(90deg,transparent,#000)]" />
        <div className="flex animate-rise flex-col gap-6 sm:flex-row sm:items-center">
          <TeamAvatar tag={team.tag} logoUrl={team.logoUrl} size={104} />
          <div className="min-w-0 space-y-2">
            <div className="font-display text-2xl font-extrabold text-white/60">{team.tag}</div>
            <h1 className="font-display text-display-lg font-black">{team.name}</h1>
            <div className="text-sm text-muted">
              {d.common.tournaments(tournaments)}, {d.common.groups(history.length)}
            </div>
            {rating && (
              <Link href="/rating?view=all" className="inline-flex items-baseline gap-2 rounded-xl bg-white/[0.05] px-3 py-1.5 text-sm hover:bg-white/[0.09]">
                <span className={`font-display text-xl font-black ${rating.rank <= 3 ? 'text-gold' : 'text-white'}`}>№{rating.rank}</span>
                <span className="text-muted">{d.teams.rankOf(rating.total)}</span>
              </Link>
            )}
          </div>
        </div>
      </section>
      {stats && stats.games + stats.reliability.missedGames > 0 && (
        <section className="nm-edge rounded-card p-5 shadow-card md:p-6">
          <TeamStatsCard stats={stats} />
        </section>
      )}

      <section className="space-y-4">
        <h2 className="nm-h2">{d.teams.history}</h2>
        {history.length === 0 ? (
          <StateEmpty title={d.teams.noHistory} hint={d.teams.noHistoryHint} />
        ) : (
          <ol className="nm-edge divide-y divide-line/60 overflow-hidden rounded-card">
            {history.map((h, i) => (
              <li key={`${h.tournamentSlug}-${h.stageName}-${h.groupName}-${i}`} className="nm-row-in" style={{ ['--i' as string]: Math.min(i, 15) }}>
                <Link href={`/events/${h.tournamentSlug}`} className="group flex items-center justify-between gap-4 p-4 transition-colors hover:bg-white/[0.03]">
                  <div className="min-w-0">
                    <div className="truncate font-semibold transition-colors group-hover:text-white">{h.tournamentTitle}</div>
                    <div className="mt-0.5 flex gap-3 text-sm text-muted">
                      <span>{h.stageName}</span>
                      <span>{h.groupName}</span>
                    </div>
                  </div>
                  <span className="shrink-0 text-right">
                    <span className="block text-xs text-muted">{d.common.slot}</span>
                    <span className="font-display text-2xl font-black leading-none">{String(h.slotNumber).padStart(2, '0')}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
        <p className="text-xs text-muted">{d.teams.note}</p>
      </section>
    </div>
  );
}
