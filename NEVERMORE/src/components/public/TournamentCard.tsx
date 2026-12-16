import { UiBadge } from '@/components/ui/UiBadge';
import { UiSpotlightLink } from '@/components/ui/UiSpotlightLink';
import { SlotGauge } from '@/components/public/SlotGauge';
import { formatDateRange, formatShortDate, formatTime } from '@/lib/helpers.format';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';
import type { Dict, Locale } from '@/lib/i18n/dictionaries';
import type { CatalogPhase, PublicCatalogTournament, PublicTournament } from '@/features/public/public-dto.mappers';

const PHASE_TONE = { registration: 'ok', upcoming: 'hi', live: 'accent', awaiting: 'warn', finished: 'muted' } as const;

function startsIn(iso: string, now: number, d: Dict, locale: Locale): string {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (minutes < 1) return d.card.soon;
  if (minutes < 60) return d.card.inMinutes(minutes);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return d.card.inHours(hours);
  return `${formatShortDate(iso, undefined, locale)}, ${formatTime(iso, undefined, locale)} ${d.msk}`;
}

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
      <path d={d} />
    </svg>
  );
}

export function TournamentCard({ tournament: t }: { tournament: PublicTournament | PublicCatalogTournament }) {
  const c = 'phase' in t ? t : null;
  const phase: CatalogPhase = c?.phase ?? (t.status === 'live' ? 'live' : t.status === 'finished' ? 'finished' : 'upcoming');
  const open = phase === 'registration' || phase === 'upcoming' || phase === 'live';
  const d = getDict();
  const locale = getLocale();
  return (
    <UiSpotlightLink
      href={`/events/${t.slug}`}
      className={`group nm-edge flex flex-col overflow-hidden rounded-card shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-lift ${phase === 'finished' ? 'opacity-80 hover:opacity-100' : ''}`}
    >
      <div className="relative aspect-[16/8] overflow-hidden bg-gradient-to-br from-accent-deep via-[#2a0a0e] to-bg">
        {t.bannerUrl ? (
          <img src={t.bannerUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]" />
        ) : (
          <>
            <div aria-hidden className="absolute inset-0 opacity-40 [background-image:linear-gradient(rgba(255,255,255,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:28px_28px]" />
            <picture>
              <source srcSet="/brand/nevermore-logo-256.webp" type="image/webp" />
              <img src="/brand/nevermore-logo-256.png" alt="" className="absolute -bottom-6 right-4 h-28 w-28 rotate-6 rounded-2xl opacity-50 transition duration-500 group-hover:rotate-3 group-hover:scale-105" />
            </picture>
          </>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/20 to-transparent" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <UiBadge tone={PHASE_TONE[phase]} dot={phase === 'live'}>
            {d.status.phase[phase]}
          </UiBadge>
          {c?.currentStage && phase !== 'finished' && <UiBadge tone="muted">{c.currentStage}</UiBadge>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4 pt-1">
        <div className="space-y-2">
          <h3 className="line-clamp-2 font-display text-2xl font-extrabold leading-[1.05] tracking-tight">{t.title}</h3>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Icon d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
              {formatDateRange(t.startsAt, t.endsAt, undefined, locale)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Icon d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.8M18 14a6 6 0 0 1 3.5 6" />
              {d.common.teams(t.teamsCount)}
            </span>
          </div>
          {t.prizeText && (
            <div className="inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-gold">
              <Icon d="M7 4h10v3a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 12v4M8 20h8M9 16h6v4H9z" />
              <span className="truncate">{t.prizeText}</span>
            </div>
          )}
        </div>
        {c && open && (c.slotsCapacity > 0 || c.nextStartAt) && (
          <div className="mt-auto space-y-2 border-t border-line/70 pt-3">
            {c.slotsCapacity > 0 && <SlotGauge filled={c.slotsFilled} capacity={c.slotsCapacity} />}
            {c.nextStartAt && (
              <div className="text-xs text-white/80">
                {d.card.nextGroup} <span className="font-semibold text-white">{startsIn(c.nextStartAt, Date.now(), d, locale)}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </UiSpotlightLink>
  );
}
