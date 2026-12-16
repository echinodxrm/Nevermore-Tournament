import type { Metadata } from 'next';
import Link from 'next/link';
import { MatchTimeline } from '@/components/public/MatchCard';
import { StateEmpty } from '@/components/states/StateEmpty';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { dayKey, groupByDay } from '@/lib/helpers.format';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';
import { listPublicMatches } from '@/features/public/public-data.service';

export const dynamic = 'force-dynamic';
export function generateMetadata(): Metadata {
  return { title: getDict().schedule.title };
}

const RANGES = [{ key: 'today' }, { key: 'tomorrow' }, { key: 'week' }] as const;
type RangeKey = (typeof RANGES)[number]['key'];

/** Начало суток по МСК (UTC+3, без перехода на летнее время). */
function mskDayStart(offsetDays: number): Date {
  const now = new Date();
  const msk = new Date(now.getTime() + 3 * 3600 * 1000);
  const start = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate() + offsetDays) - 3 * 3600 * 1000;
  return new Date(start);
}

export default async function SchedulePage({ searchParams }: { searchParams: { range?: string } }) {
  const range: RangeKey = RANGES.some((r) => r.key === searchParams.range) ? (searchParams.range as RangeKey) : 'week';
  const from = range === 'tomorrow' ? mskDayStart(1) : mskDayStart(0);
  const to = range === 'today' ? mskDayStart(1) : range === 'tomorrow' ? mskDayStart(2) : mskDayStart(7);
  const matches = await listPublicMatches({ from, to, limit: 300 });
  const locale = getLocale();
  const d = getDict();
  const t = d.schedule;
  const days = groupByDay(matches, undefined, locale);
  const todayKey = dayKey(new Date().toISOString());

  return (
    <div className="space-y-8">
      <UiPageHeader title={t.title} hint={t.hint} />
      <nav aria-label={t.period} className="inline-flex gap-1 rounded-2xl bg-white/[0.03] p-1 ring-1 ring-inset ring-line">
        {RANGES.map((r) => (
          <Link
            key={r.key}
            href={`/schedule?range=${r.key}`}
            aria-current={range === r.key ? 'page' : undefined}
            className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition duration-200 ${range === r.key ? 'bg-white text-bg shadow-card' : 'text-muted hover:text-white'}`}
          >
            {t[r.key]}
          </Link>
        ))}
      </nav>
      {days.length === 0 ? (
        <StateEmpty title={t.empty} hint={t.emptyHint} />
      ) : (
        days.map((day) => (
          <section key={day.key} className="space-y-3">
            <h2 className="sticky top-16 z-10 -mx-4 bg-bg/80 px-4 py-2 backdrop-blur-md first-letter:uppercase">
              <span className="font-display text-display-sm font-extrabold">{day.key === todayKey ? t.today : day.label}</span>
              {day.key === todayKey && <span className="ml-3 text-sm font-medium text-muted">{day.label}</span>}
              <span className="ml-3 text-sm text-muted">
                {d.common.games(day.items.length)}
              </span>
            </h2>
            <MatchTimeline matches={day.items} showDate={false} />
          </section>
        ))
      )}
    </div>
  );
}
