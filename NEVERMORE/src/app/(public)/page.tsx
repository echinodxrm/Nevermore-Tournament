import { AdSlot } from '@/components/public/AdSlot';
import Link from 'next/link';
import { NextMatchHero } from '@/components/public/NextMatchHero';
import { MatchTimeline } from '@/components/public/MatchCard';
import { TournamentCard } from '@/components/public/TournamentCard';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { StateEmpty } from '@/components/states/StateEmpty';
import { listPublicMatches, listPublicTeams, listPublicTournaments } from '@/features/public/public-data.service';
import { listPublicNews } from '@/features/news/news.service';
import { BroadcastTicker, type TickerItem } from '@/components/public/BroadcastTicker';
import { NewsCard } from '@/components/news/NewsCard';
import { formatTime } from '@/lib/helpers.format';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';

export const dynamic = 'force-dynamic';

function SectionHead({ title, href, linkText }: { title: string; href: string; linkText: string }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <h2 className="nm-h2">{title}</h2>
      <Link href={href} className="shrink-0 text-sm font-medium text-muted underline-offset-4 transition-colors hover:text-white hover:underline">
        {linkText}
      </Link>
    </div>
  );
}

/** Цифры площадки: число «набирается» при загрузке (CSS-счётчик, без JS). */
function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="space-y-1">
      <div className="nm-count font-display text-display-md font-black leading-none" style={{ ['--nm-num' as string]: value }} aria-hidden />
      <span className="sr-only">{value}</span>
      <div className="text-sm text-muted">{label}</div>
    </div>
  );
}

export default async function HomePage() {
  // Матчи, начавшиеся до 3 часов назад, ещё могут идти
  const [matches, tournaments, teams, news] = await Promise.all([
    listPublicMatches({ from: new Date(Date.now() - 3 * 3600 * 1000), limit: 12 }),
    listPublicTournaments(24),
    listPublicTeams(16),
    listPublicNews({ limit: 3 }).catch(() => []), // новости не главное: их сбой не ломает страницу
  ]);
  const upcoming = matches.filter((m) => m.status !== 'finished');
  const hero = upcoming.find((m) => m.status === 'live') ?? upcoming[0] ?? null;
  const rest = upcoming.filter((m) => m !== hero).slice(0, 5);
  // На главной — сначала то, куда можно прийти сейчас: Live, открытая регистрация, скоро
  const order = { live: 0, registration: 1, upcoming: 2, awaiting: 3, finished: 4 } as const;
  const featured = [...tournaments].sort((a, b) => order[a.phase] - order[b.phase]).slice(0, 6);
  const liveCount = tournaments.filter((t) => t.phase === 'live').length;
  const openCount = tournaments.filter((t) => t.phase === 'registration').length;
  const d = getDict();
  const h = d.home;
  const locale = getLocale();

  const ticker: TickerItem[] = [
    ...upcoming
      .filter((m) => m.status === 'live')
      .slice(0, 3)
      .map((m) => ({ key: `l${m.id}`, label: h.tickerLive, text: h.tickerLiveText(m.tournamentTitle, m.groupName, m.gameNumber), href: `/events/${m.tournamentSlug}`, tone: 'live' as const })),
    ...tournaments
      .filter((t) => t.phase === 'registration' && t.slotsCapacity > t.slotsFilled)
      .slice(0, 3)
      .map((t) => ({ key: `r${t.id}`, label: h.tickerReg, text: h.tickerRegText(t.title, t.slotsCapacity - t.slotsFilled, t.slotsCapacity), href: `/events/${t.slug}`, tone: 'open' as const })),
    ...upcoming
      .filter((m) => m.status === 'scheduled')
      .slice(0, 3)
      .map((m) => ({ key: `s${m.id}`, label: formatTime(m.startsAt, undefined, locale), text: `${m.tournamentTitle}, ${m.groupName}`, href: `/events/${m.tournamentSlug}`, tone: 'soon' as const })),
    ...news.slice(0, 2).map((n) => ({ key: `n${n.slug}`, label: h.tickerNews, text: n.title, href: `/news/${n.slug}`, tone: 'news' as const })),
  ];

  return (
    <div className="space-y-16">
      <div className="space-y-4">
        <NextMatchHero match={hero} bannerUrl={hero ? (tournaments.find((t) => t.slug === hero.tournamentSlug)?.bannerUrl ?? null) : null} />
        <BroadcastTicker items={ticker} />
        <AdSlot slot="home_top" />
      </div>

      {tournaments.length > 0 && (
        <section aria-label={h.statsLabel} className="grid grid-cols-2 gap-6 border-y border-white/[0.06] py-8 sm:grid-cols-4">
          <Stat value={tournaments.length} label={h.statTournaments(tournaments.length)} />
          <Stat value={liveCount} label={h.statLive} />
          <Stat value={openCount} label={h.statOpen} />
          <Stat value={teams.length} label={h.statTeams(teams.length)} />
        </section>
      )}

      <section className="space-y-5">
        <SectionHead title={h.nextGames} href="/schedule" linkText={h.allSchedule} />
        {rest.length > 0 ? (
          <MatchTimeline matches={rest} />
        ) : (
          <StateEmpty title={h.noOtherGames} hint={h.noOtherGamesHint} />
        )}
      </section>

      <AdSlot slot="home_inline" />

      <section className="space-y-5">
        <SectionHead title={h.tournaments} href="/events" linkText={h.allTournaments} />
        {featured.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((t) => (
              <TournamentCard key={t.id} tournament={t} />
            ))}
          </div>
        ) : (
          <StateEmpty title={h.noTournaments} hint={h.noTournamentsHint} />
        )}
      </section>

      {news.length > 0 && (
        <section className="space-y-5">
          <SectionHead title={h.news} href="/news" linkText={h.allNews} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {news.map((n) => (
              <NewsCard key={n.slug} news={n} />
            ))}
          </div>
        </section>
      )}

      {teams.length > 0 && (
        <section className="space-y-5">
          <SectionHead title={h.teams} href="/teams" linkText={h.allTeams} />
          <div className="nm-fade-x -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2">
            {teams.map((t) => (
              <Link
                key={t.slug}
                href={`/teams/${t.slug}`}
                className="group flex w-24 shrink-0 snap-start flex-col items-center gap-2 rounded-2xl p-2 text-center transition hover:bg-white/[0.03]"
              >
                <span className="transition duration-300 group-hover:-translate-y-1">
                  <TeamAvatar tag={t.tag} logoUrl={t.logoUrl} size={64} />
                </span>
                <span className="w-full truncate text-xs font-semibold text-white/80">{t.tag}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
