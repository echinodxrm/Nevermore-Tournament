import { AdSlot } from '@/components/public/AdSlot';
import { StreamPlayer } from '@/components/public/StreamPlayer';
import { getServerEnv } from '@/config/env.config';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GroupStatusBadge, StageStatusBadge, TournamentStatusBadge } from '@/components/public/StatusBadges';
import { MatchTimeline } from '@/components/public/MatchCard';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { StandingsTable } from '@/components/public/StandingsTable';
import { UiLocalTime } from '@/components/ui/UiLocalTime';
import { BrandGlow } from '@/components/brand/BrandGlow';
import { StageNav } from '@/components/public/StageNav';
import { StageRecords } from '@/components/public/StageRecords';
import { listTournamentRecords } from '@/features/records/stage-records.service';
import { NewsCard } from '@/components/news/NewsCard';
import { listPublicNews } from '@/features/news/news.service';
import { StateEmpty } from '@/components/states/StateEmpty';
import { UiBadge } from '@/components/ui/UiBadge';
import { formatDateRange, formatPoints, formatShortDate, formatTime } from '@/lib/helpers.format';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';
import { getPublicTournament, listPublicMatches } from '@/features/public/public-data.service';
import type { PublicGroup, PublicStandings } from '@/features/public/public-dto.mappers';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const data = await getPublicTournament(params.slug);
  if (!data) return { title: getDict().event.notFound };
  return { title: data.tournament.title, description: data.tournament.description.slice(0, 160) || undefined };
}

function GroupCard({ group, standings }: { group: PublicGroup; standings: PublicStandings | null }) {
  const live = group.status === 'running';
  const d = getDict();
  const locale = getLocale();
  return (
    <div className={`nm-edge min-w-0 space-y-4 rounded-card p-4 shadow-card md:p-5 ${live ? 'ring-1 ring-accent/40' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-display text-2xl font-extrabold leading-none tracking-tight">{group.name}</h4>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
            <span className="tabular-nums">{group.startsAt ? `${formatShortDate(group.startsAt, undefined, locale)}, ${formatTime(group.startsAt, undefined, locale)} ${d.msk}` : d.common.timeTbd}</span>
            {group.startsAt && <UiLocalTime iso={group.startsAt} locale={locale} className="text-hi" />}
            {group.mapName && <span>{group.mapName}</span>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <UiBadge tone={group.overCapacity ? 'warn' : group.filled >= group.capacity ? 'ok' : 'muted'}>
            {group.filled}/{group.capacity}
          </UiBadge>
          <GroupStatusBadge status={group.status} />
        </div>
      </div>
      {standings && standings.rows.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="inline-flex items-center gap-2">
              <span className="flex gap-0.5" aria-hidden>
                {Array.from({ length: standings.gamesTotal }, (_, i) => (
                  <span key={i} className={`h-1.5 w-4 rounded-full ${i < standings.gamesPublished ? 'bg-accent' : 'bg-white/10'}`} />
                ))}
              </span>
              {d.event.played(standings.gamesPublished, standings.gamesTotal)}
            </span>
            {standings.rows.some((r) => r.projected !== null) && <span>{d.event.forecastNote}</span>}
            {standings.updated && <UiBadge tone="warn">{d.common.updated}</UiBadge>}
          </div>
          <StandingsTable
            caption={d.event.groupTable(group.name)}
            rows={standings.rows.map((r) => ({
              key: r.team.slug,
              rank: r.rank,
              team: { name: r.team.name, tag: r.team.tag, logoUrl: r.team.logoUrl, href: `/teams/${r.team.slug}` },
              games: r.games,
              wwcd: r.wwcd,
              placementPoints: r.placementPoints,
              elimPoints: r.elimPoints,
              kills: r.kills,
              total: r.total,
              projected: r.projected,
            }))}
          />
        </div>
      ) : group.slots.some((s) => s.team) ? (
        <ol className="grid gap-x-4 sm:grid-cols-2">
          {group.slots
            .filter((s) => s.team)
            .map((s, i) => (
              <li key={s.slotNumber} className="nm-row-in flex items-center gap-3 border-b border-line/50 py-2" style={{ ['--i' as string]: Math.min(i, 20) }}>
                <span className="w-6 text-right font-display text-lg font-bold tabular-nums text-white/40">{String(s.slotNumber).padStart(2, '0')}</span>
                <TeamAvatar tag={s.team?.tag ?? ''} logoUrl={s.team?.logoUrl ?? null} size={28} />
                <Link href={`/teams/${s.team?.slug ?? ''}`} className="min-w-0 flex-1 truncate text-sm transition-colors hover:text-accent-text">
                  <span className="text-white/55">{s.team?.tag}</span> <span className="font-semibold">{s.team?.name}</span>
                </Link>
                {s.confirmed && (
                  <span className="text-xs font-semibold text-ok" title={d.event.confirmedTitle}>
                    ✓<span className="sr-only">{d.event.confirmed}</span>
                  </span>
                )}
              </li>
            ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">{d.event.noTeams}</p>
      )}
    </div>
  );
}

function Fact({ label, children, tone }: { label: string; children: React.ReactNode; tone?: 'gold' }) {
  return (
    <div className="rounded-2xl bg-black/30 px-4 py-3 ring-1 ring-inset ring-white/10 backdrop-blur-sm">
      <div className="text-xs text-white/60">{label}</div>
      <div className={`mt-0.5 font-display text-xl font-extrabold leading-tight ${tone === 'gold' ? 'text-gold' : ''}`}>{children}</div>
    </div>
  );
}

export default async function EventPage({ params }: { params: { slug: string } }) {
  const data = await getPublicTournament(params.slug);
  if (!data) notFound();
  const { tournament: t, stages, standings, pointsRules } = data;
  const d = getDict();
  const locale = getLocale();
  // Стрим: идущая стадия со включённой трансляцией, иначе финал, иначе любая
  const streams = stages.filter((s) => s.streamUrl);
  const streamStage = streams.find((s) => s.status === 'running') ?? streams.find((s) => s.isFinal) ?? streams[0] ?? null;
  const siteHost = (() => {
    try {
      return new URL(getServerEnv().APP_BASE_URL).host;
    } catch {
      return 'localhost';
    }
  })();
  const [matches, news, records] = await Promise.all([
    listPublicMatches({ from: new Date(Date.now() - 3 * 3600 * 1000), limit: 6, tournamentSlug: t.slug }),
    listPublicNews({ limit: 3, tournamentSlug: t.slug }).catch(() => []), // новости не главное: их сбой не ломает страницу
    listTournamentRecords(t.id).catch(() => ({ records: [], streakTop: 3 })),
  ]);

  return (
    <div className="space-y-14">
      <section className="nm-edge relative isolate min-h-[360px] overflow-hidden rounded-[28px] shadow-lift">
        {t.bannerUrl ? (
          <img src={t.bannerUrl} alt="" className="absolute inset-0 -z-10 h-full w-full animate-fade-in object-cover" />
        ) : (
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-accent-deep via-[#1d080c] to-bg">
            <div className="absolute inset-0 opacity-40 [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:48px_48px]" />
            <BrandGlow size={300} rotate={8} className="absolute -right-10 top-8 opacity-40 md:right-12" />
          </div>
        )}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-bg via-bg/70 to-bg/10" />
        <div className="flex min-h-[360px] flex-col justify-end gap-5 p-6 md:p-10">
          <div className="animate-rise">
            <TournamentStatusBadge status={t.status} />
          </div>
          <h1 className="max-w-4xl animate-rise font-display text-display-lg font-black [animation-delay:80ms]">{t.title}</h1>
          <div className="grid animate-rise grid-cols-2 gap-2 [animation-delay:160ms] sm:flex sm:flex-wrap">
            <Fact label={d.event.dates}>{formatDateRange(t.startsAt, t.endsAt, undefined, locale)}</Fact>
            <Fact label={d.event.teams}>{t.teamsCount}</Fact>
            {t.formatText && <Fact label={d.event.format}>{t.formatText}</Fact>}
            {t.prizeText && (
              <Fact label={d.event.prize} tone="gold">
                {t.prizeText}
              </Fact>
            )}
          </div>
        </div>
      </section>

      {streamStage?.streamUrl && (
        <StreamPlayer url={streamStage.streamUrl} stageName={streamStage.name} siteHost={siteHost} title={d.event.stream} openLabel={d.event.streamOpen} />
      )}

      {t.organizerUrl && (
        <a
          href={t.organizerUrl}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-line bg-card px-4 py-2.5 text-sm font-semibold transition-colors hover:border-accent"
        >
          Telegram организатора
        </a>
      )}

      {t.description && <p className="max-w-3xl whitespace-pre-line text-base leading-relaxed text-white/80">{t.description}</p>}

      <AdSlot slot="event_page" />

      {matches.length > 0 && (
        <section className="space-y-5">
          <h2 className="nm-h2">{d.event.nextGames}</h2>
          <MatchTimeline matches={matches} />
        </section>
      )}

      {news.length > 0 && (
        <section className="space-y-5">
          <h2 className="nm-h2">{d.event.news}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {news.map((n) => (
              <NewsCard key={n.slug} news={n} />
            ))}
          </div>
        </section>
      )}

      <section className="space-y-10">
        <h2 className="nm-h2">{d.event.stages}</h2>
        {stages.length > 1 && <StageNav label={d.event.stagesNav} liveLabel={d.event.live} stages={stages.map((s) => ({ id: s.id, name: s.name, live: s.status === 'running' }))} />}
        {stages.length === 0 ? (
          <StateEmpty title={d.event.noStages} hint={d.event.noStagesHint} />
        ) : (
          stages.map((stage, si) => {
            const filled = stage.groups.reduce((n, g) => n + g.filled, 0);
            const capacity = stage.groups.reduce((n, g) => n + g.capacity, 0);
            return (
              <div key={stage.id} id={`stage-${stage.id}`} className="scroll-mt-32 space-y-4">
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-white/[0.06] pb-3">
                  <span aria-hidden className="font-display text-display-md font-black leading-none text-white/15">{String(si + 1).padStart(2, '0')}</span>
                  <h3 className="font-display text-display-md font-black leading-none">{stage.name}</h3>
                  <div className="flex flex-wrap items-center gap-2 pb-1">
                    <StageStatusBadge status={stage.status} />
                    {stage.isFinal && <UiBadge tone="gold">{d.common.final}</UiBadge>}
                    <span className="text-sm text-muted">
                      {d.common.groups(stage.groups.length)}, {d.common.seats(filled, capacity)}
                    </span>
                  </div>
                </div>
                {pointsRules[stage.id] && stage.groups.some((g) => standings[g.id]) && (
                  <details className="group rounded-xl text-sm text-muted">
                    <summary className="cursor-pointer list-none text-sm font-medium text-white/80 transition-colors hover:text-white">
                      <span className="mr-1.5 inline-block transition-transform group-open:rotate-90">›</span>{d.event.howPoints}
                    </summary>
                    <p className="mt-2 pl-4">
                      {d.event.pointsRule(pointsRules[stage.id]?.placement ?? '', formatPoints(pointsRules[stage.id]?.killPoints ?? 0), pointsRules[stage.id]?.tiebreak ?? '')}
                    </p>
                  </details>
                )}
                <StageRecords records={records.records.filter((r) => r.stageId === stage.id)} streakTop={records.streakTop} />
                {stage.groups.length === 0 ? (
                  <p className="text-sm text-muted">{d.event.groupsLater}</p>
                ) : (
                  <div className={`grid gap-4 ${stage.groups.some((g) => standings[g.id]) ? '' : 'md:grid-cols-2'}`}>
                    {stage.groups.map((g) => (
                      <GroupCard key={g.id} group={g} standings={standings[g.id] ?? null} />
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
