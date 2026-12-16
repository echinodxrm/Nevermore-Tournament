import type { Metadata } from 'next';
import Link from 'next/link';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { RatingTable } from '@/components/public/RatingTable';
import { ensurePreviousMonthClosed, getRating, getRatingArchive } from '@/features/rating/rating.service';
import { mskMonthOf } from '@/features/rating/rating.calculator';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';
import { monthName } from '@/lib/i18n/dictionaries';

export const dynamic = 'force-dynamic';
export function generateMetadata(): Metadata {
  const t = getDict().rating;
  return { title: t.title, description: t.hint };
}

type View = 'month' | 'all' | 'archive';


function Tab({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition ${active ? 'bg-accent text-white' : 'bg-white/[0.04] text-muted hover:bg-white/[0.08] hover:text-white'}`}
    >
      {children}
    </Link>
  );
}

export default async function RatingPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const raw = typeof searchParams.view === 'string' ? searchParams.view : 'month';
  const view: View = raw === 'all' || raw === 'archive' ? raw : 'month';
  const finalsOnly = searchParams.finals === '1';
  await ensurePreviousMonthClosed();
  const month = mskMonthOf(new Date());
  const t = getDict().rating;

  return (
    <div className="space-y-8">
      <UiPageHeader title={t.title} hint={t.hint} />
      <nav aria-label={t.view} className="flex flex-wrap gap-2">
        <Tab href="/rating" active={view === 'month'}>
          {t.month}
        </Tab>
        <Tab href="/rating?view=all" active={view === 'all'}>
          {t.allTime}
        </Tab>
        <Tab href="/rating?view=archive" active={view === 'archive'}>
          {t.archive}
        </Tab>
      </nav>
      {view === 'archive' ? <Archive /> : <Current view={view} finalsOnly={view === 'month' || finalsOnly} month={view === 'month' ? month : null} />}
    </div>
  );
}

async function Current({ view, finalsOnly, month }: { view: View; finalsOnly: boolean; month: string | null }) {
  const items = await getRating({ finalsOnly, month });
  const t = getDict().rating;
  const locale = getLocale();
  const labels = { team: t.team, points: t.points, kills: t.kills, games: t.games };
  return (
    <section className="space-y-4">
      {view === 'all' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href="/rating?view=all" className={`rounded-lg px-3 py-1.5 ${!finalsOnly ? 'bg-white/10 text-white' : 'text-muted hover:text-white'}`}>
            {t.allTournaments}
          </Link>
          <Link href="/rating?view=all&finals=1" className={`rounded-lg px-3 py-1.5 ${finalsOnly ? 'bg-white/10 text-white' : 'text-muted hover:text-white'}`}>
            {t.finalsOnly}
          </Link>
        </div>
      )}
      {month && <p className="text-sm text-muted">{t.monthNote(monthName(locale, month))}</p>}
      {items.length === 0 ? (
        <StateEmpty title={t.empty} hint={month ? t.emptyMonth : t.emptyAll} />
      ) : (
        <RatingTable
          caption={t.caption}
          labels={labels}
          rows={items.map((e) => ({ key: e.team.slug, rank: e.rank, name: e.team.name, tag: e.team.tag, slug: e.team.slug, logoUrl: e.team.logoUrl, points: e.points, kills: e.kills, games: e.games, wwcd: e.wwcd }))}
        />
      )}
      <p className="text-xs text-muted">{t.order}</p>
    </section>
  );
}

async function Archive() {
  const { months, hall } = await getRatingArchive();
  const t = getDict().rating;
  const locale = getLocale();
  const labels = { team: t.team, points: t.points, kills: t.kills, games: t.games };
  if (months.length === 0) return <StateEmpty title={t.archiveEmpty} hint={t.archiveEmptyHint} />;
  return (
    <div className="space-y-10">
      {hall.length > 0 && (
        <section className="space-y-4">
          <h2 className="nm-h2">{t.hall}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {hall.map((h) => (
              <li key={h.teamSlug ?? h.teamName} className="rounded-card border border-gold/25 bg-gold/[0.04] p-4">
                <div className="flex items-baseline justify-between gap-2">
                  {h.teamSlug ? (
                    <Link href={`/teams/${h.teamSlug}`} className="truncate font-display text-2xl font-extrabold hover:text-accent-text">
                      {h.teamName}
                    </Link>
                  ) : (
                    <span className="truncate font-display text-2xl font-extrabold">{h.teamName}</span>
                  )}
                  <span className="shrink-0 font-display text-3xl font-black text-gold">×{h.titles}</span>
                </div>
                <p className="mt-1 text-sm text-muted">
                  {t.titles(h.titles, h.months.map((m) => monthName(locale, m)).join(', '))}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {months.map((m) => (
        <section key={m.month} className="space-y-3">
          <h2 className="font-display text-2xl font-extrabold capitalize">{monthName(locale, m.month)}</h2>
          <RatingTable
            caption={t.finalsOf(monthName(locale, m.month))}
            labels={labels}
            rows={m.rows.map((r, i) => ({ key: `${m.month}-${i}`, rank: r.rank, name: r.teamName, tag: r.teamTag, slug: r.teamSlug, logoUrl: null, points: r.points, kills: r.kills, games: r.games, wwcd: r.wwcd }))}
          />
        </section>
      ))}
    </div>
  );
}
