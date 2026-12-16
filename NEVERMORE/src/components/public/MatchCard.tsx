import Link from 'next/link';
import { MatchStatusBadge } from '@/components/public/StatusBadges';
import { UiLocalTime } from '@/components/ui/UiLocalTime';
import { formatShortDate, formatTime } from '@/lib/helpers.format';
import type { PublicMatch } from '@/features/public/public-dto.mappers';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';

/**
 * Лента матчей: время крупно слева, вертикальная линия с точками — как расписание эфира.
 * Точка: идёт — красная с пульсом, сыграно — приглушённая, впереди — контур.
 */
function Dot({ status }: { status: PublicMatch['status'] }) {
  if (status === 'live') {
    return (
      <span aria-hidden className="relative flex h-3 w-3">
        <span className="absolute inset-0 animate-ping rounded-full bg-accent" />
        <span className="relative block h-3 w-3 rounded-full bg-accent ring-4 ring-bg" />
      </span>
    );
  }
  if (status === 'finished') return <span aria-hidden className="block h-2.5 w-2.5 rounded-full bg-line ring-4 ring-bg" />;
  return <span aria-hidden className="block h-3 w-3 rounded-full border-2 border-white/60 bg-bg ring-4 ring-bg" />;
}

export function MatchRow({ match, showDate = true }: { match: PublicMatch; showDate?: boolean }) {
  const locale = getLocale();
  const meta = [match.stageName, match.groupName, match.mapName, match.gameNumber > 1 ? getDict().common.game(match.gameNumber) : null].filter(Boolean);
  return (
    <li className="relative grid grid-cols-[4.5rem_1.5rem_1fr] items-start gap-x-2 sm:grid-cols-[5.5rem_2rem_1fr]">
      <div className="pt-3 text-right">
        <div className={`font-display text-[1.75rem] font-extrabold leading-none tabular-nums ${match.status === 'finished' ? 'text-white/45' : ''}`}>{formatTime(match.startsAt, undefined, locale)}</div>
        {showDate && <div className="mt-1 text-xs text-muted">{formatShortDate(match.startsAt, undefined, locale)}</div>}
        <UiLocalTime iso={match.startsAt} locale={locale} className="mt-0.5 block text-[11px] leading-tight text-hi" />
      </div>
      <div className="relative flex h-full justify-center">
        <span aria-hidden className="absolute inset-y-0 w-px bg-gradient-to-b from-line via-line to-transparent" />
        <span className="relative mt-[1.1rem] flex">
          <Dot status={match.status} />
        </span>
      </div>
      <Link
        href={`/events/${match.tournamentSlug}`}
        className={`group mb-2 flex min-w-0 items-center gap-3 rounded-2xl border px-4 py-3 transition duration-200 hover:-translate-y-px ${
          match.status === 'live' ? 'border-accent/40 bg-accent/[0.07] hover:border-accent/70' : 'border-transparent hover:border-line hover:bg-white/[0.03]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold transition-colors group-hover:text-white">{match.tournamentTitle}</div>
          {meta.length > 0 && (
            <div className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted">
              {meta.map((m) => (
                <span key={m}>{m}</span>
              ))}
            </div>
          )}
        </div>
        <MatchStatusBadge status={match.status} hideScheduled />
      </Link>
    </li>
  );
}

export function MatchTimeline({ matches, showDate = true }: { matches: PublicMatch[]; showDate?: boolean }) {
  return (
    <ol className="space-y-0">
      {matches.map((m) => (
        <MatchRow key={m.id} match={m} showDate={showDate} />
      ))}
    </ol>
  );
}

/** Одна карточка матча (совместимость: везде, где нужен единичный матч без ленты). */
export function MatchCard({ match }: { match: PublicMatch }) {
  return <MatchTimeline matches={[match]} />;
}
