import Link from 'next/link';
import { UiLocalTime } from '@/components/ui/UiLocalTime';
import { uiButtonClass } from '@/components/ui/UiButton';
import { Countdown } from '@/components/public/Countdown';
import { formatShortDate, formatTime } from '@/lib/helpers.format';
import type { PublicMatch } from '@/features/public/public-dto.mappers';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';

/**
 * Первый экран главной. Справа — баннер турнира ближайшей игры, плавно уходящий в фон;
 * без баннера — логотип в «свете прожекторов» (два луча медленно качаются, как на сцене).
 */
function HeroArt({ bannerUrl }: { bannerUrl: string | null }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 opacity-30 [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_75%_40%,#000_10%,transparent_70%)]" />
      <div className="absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-accent/25 blur-[100px]" />
      {bannerUrl ? (
        <img
          src={bannerUrl}
          alt=""
          className="absolute inset-y-0 right-0 h-full w-full animate-fade-in object-cover opacity-70 [mask-image:linear-gradient(to_left,#000_35%,transparent_85%)] md:w-[70%]"
        />
      ) : (
        <>
          <div className="absolute -top-32 right-[18%] h-[140%] w-40 origin-top rotate-[18deg] animate-beam bg-gradient-to-b from-white/[0.10] via-accent/[0.08] to-transparent blur-2xl" />
          <div className="absolute -top-32 right-[2%] h-[140%] w-32 origin-top -rotate-[14deg] animate-beam bg-gradient-to-b from-accent/[0.18] via-accent/[0.05] to-transparent blur-2xl [animation-delay:-3s]" />
          <div className="absolute right-[6%] top-1/2 hidden -translate-y-1/2 md:block">
            <div className="absolute inset-0 scale-125 rounded-full bg-accent/30 blur-[80px]" />
            <picture>
              <source srcSet="/brand/nevermore-logo-512.webp" type="image/webp" />
              <img src="/brand/nevermore-logo-512.png" alt="" className="relative h-[300px] w-[300px] -rotate-6 animate-fade-in rounded-[48px] shadow-glow lg:h-[340px] lg:w-[340px]" />
            </picture>
          </div>
        </>
      )}
    </div>
  );
}

function Meta({ children }: { children: React.ReactNode }) {
  return <span className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-sm text-white/85 ring-1 ring-inset ring-white/10">{children}</span>;
}

export function NextMatchHero({ match, bannerUrl = null }: { match: PublicMatch | null; bannerUrl?: string | null }) {
  const live = match?.status === 'live';
  const locale = getLocale();
  const d = getDict();
  return (
    <section className="nm-edge relative isolate min-h-[440px] overflow-hidden rounded-[28px] shadow-lift md:min-h-[480px]">
      <HeroArt bannerUrl={bannerUrl} />
      <div className="relative flex min-h-[440px] flex-col justify-end gap-6 p-6 md:min-h-[480px] md:max-w-[62%] md:p-10">
        {match ? (
          <>
            <p className="flex animate-rise items-center gap-2 text-sm font-semibold text-white/80">
              <span aria-hidden className={`h-2 w-2 rounded-full ${live ? 'animate-pulse-dot bg-accent' : 'bg-zone'}`} />
              {live ? d.hero.liveNow : d.hero.next}
            </p>
            <div className="animate-rise space-y-2 [animation-delay:80ms]">
              <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
                <span className="font-display text-display-xl font-black tabular-nums">{formatTime(match.startsAt, undefined, locale)}</span>
                <span className="pb-2 font-display text-2xl font-bold text-white/70 md:pb-3 md:text-3xl">{formatShortDate(match.startsAt, undefined, locale)}, {d.msk}</span>
              </div>
              <UiLocalTime iso={match.startsAt} locale={locale} className="block text-sm font-medium text-hi" />
            </div>
            <div className="animate-rise [animation-delay:160ms]">
              <Countdown iso={match.startsAt} live={live} locale={locale} />
            </div>
            <div className="animate-rise space-y-3 [animation-delay:240ms]">
              <h1 className="font-display text-display-md font-extrabold leading-none">{match.tournamentTitle}</h1>
              <div className="flex flex-wrap gap-1.5">
                {match.stageName && <Meta>{match.stageName}</Meta>}
                {match.groupName && <Meta>{match.groupName}</Meta>}
                {match.mapName && <Meta>{match.mapName}</Meta>}
                {match.gameNumber > 1 && <Meta>{d.common.Game(match.gameNumber)}</Meta>}
              </div>
            </div>
            <div className="flex animate-rise flex-wrap gap-2 [animation-delay:320ms]">
              <Link href={`/events/${match.tournamentSlug}`} className={uiButtonClass('primary', 'px-6')}>
                {d.hero.openTournament}
              </Link>
              <Link href="/schedule" className={uiButtonClass('ghost')}>
                {d.hero.schedule}
              </Link>
            </div>
          </>
        ) : (
          <>
            <h1 className="animate-rise font-display text-display-xl font-black">
              {d.hero.tournaments}
              <br />
              PUBG Mobile
            </h1>
            <p className="max-w-md animate-rise text-base leading-relaxed text-white/75 [animation-delay:100ms]">
              {d.hero.emptyLead}
            </p>
            <div className="animate-rise [animation-delay:200ms]">
              <Link href="/events" className={uiButtonClass('primary', 'px-6')}>
                {d.hero.browse}
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
