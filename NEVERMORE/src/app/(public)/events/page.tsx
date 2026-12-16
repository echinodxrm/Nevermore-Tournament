import { AdSlot } from '@/components/public/AdSlot';
import type { Metadata } from 'next';
import Link from 'next/link';
import { TournamentCard } from '@/components/public/TournamentCard';
import { getDict } from '@/lib/i18n/i18n.server';
import { StateEmpty } from '@/components/states/StateEmpty';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { listPublicTournaments } from '@/features/public/public-data.service';
import type { CatalogPhase, PublicCatalogTournament } from '@/features/public/public-dto.mappers';

export const dynamic = 'force-dynamic';
export function generateMetadata(): Metadata {
  return { title: getDict().events.title };
}

const PHASES: CatalogPhase[] = ['live', 'registration', 'upcoming', 'awaiting', 'finished'];
const PHASE_ORDER: Record<CatalogPhase, number> = { live: 0, registration: 1, upcoming: 2, awaiting: 3, finished: 4 };

type Filters = { phase: CatalogPhase | null; stage: string | null; q: string };

function readFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const phase = one(sp.status);
  return {
    phase: (PHASES as string[]).includes(phase) ? (phase as CatalogPhase) : null,
    stage: one(sp.stage).slice(0, 40) || null,
    q: one(sp.q).trim().slice(0, 60),
  };
}

function href(f: Filters, patch: Partial<Filters>): string {
  const next = { ...f, ...patch };
  const p = new URLSearchParams();
  if (next.phase) p.set('status', next.phase);
  if (next.stage) p.set('stage', next.stage);
  if (next.q) p.set('q', next.q);
  const s = p.toString();
  return s ? `/events?${s}` : '/events';
}

function Chip({ to, active, children }: { to: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={to}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-medium transition duration-200 ${
        active ? 'bg-white text-bg shadow-card' : 'bg-white/[0.03] text-muted ring-1 ring-inset ring-line hover:bg-white/[0.06] hover:text-white'
      }`}
    >
      {children}
    </Link>
  );
}

function matches(t: PublicCatalogTournament, f: Filters, ignore?: keyof Filters): boolean {
  if (ignore !== 'phase' && f.phase && t.phase !== f.phase) return false;
  if (ignore !== 'stage' && f.stage && t.currentStage !== f.stage) return false;
  if (f.q && !`${t.title} ${t.formatText ?? ''}`.toLowerCase().includes(f.q.toLowerCase())) return false;
  return true;
}

export default async function EventsPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const all = await listPublicTournaments(100);
  const f = readFilters(searchParams);
  const list = all.filter((t) => matches(t, f)).sort((a, b) => PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase]);
  const forPhase = all.filter((t) => matches(t, f, 'phase'));
  const stages = [...new Set(all.filter((t) => matches(t, f, 'stage') && t.phase !== 'finished').map((t) => t.currentStage).filter((s): s is string => !!s))];
  const filtered = f.phase !== null || f.stage !== null || f.q !== '';
  const d = getDict();
  const e = d.events;

  return (
    <div className="space-y-8">
      <UiPageHeader title={e.title} hint={e.hint} />
      <AdSlot slot="events" />

      <div className="space-y-3">
        <form action="/events" className="relative flex max-w-md gap-2" role="search">
          {f.phase && <input type="hidden" name="status" value={f.phase} />}
          {f.stage && <input type="hidden" name="stage" value={f.stage} />}
          <label htmlFor="catalog-q" className="sr-only">
            {e.search}
          </label>
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            id="catalog-q"
            name="q"
            type="search"
            defaultValue={f.q}
            maxLength={60}
            placeholder={e.searchPlaceholder}
            className="min-h-11 w-full rounded-xl border border-line bg-black/30 pl-10 pr-4 text-sm text-white outline-none transition placeholder:text-muted/60 hover:border-white/20 focus:border-accent focus:ring-4 focus:ring-accent/15"
          />
          <button type="submit" className="min-h-11 shrink-0 rounded-xl bg-white/[0.06] px-4 text-sm font-semibold text-white ring-1 ring-inset ring-line transition hover:bg-white/[0.1]">
            {e.find}
          </button>
        </form>
        <nav aria-label={e.statusNav} className="nm-fade-x -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
          <Chip to={href(f, { phase: null })} active={f.phase === null}>
            {e.all} <span className="tabular-nums opacity-70">{forPhase.length}</span>
          </Chip>
          {PHASES.map((p) => {
            const n = forPhase.filter((t) => t.phase === p).length;
            return (
              <Chip key={p} to={href(f, { phase: p })} active={f.phase === p}>
                {p === 'live' && n > 0 && <span aria-hidden className="h-2 w-2 animate-pulse-dot rounded-full bg-accent" />}
                {d.status.phase[p]} <span className="tabular-nums opacity-70">{n}</span>
              </Chip>
            );
          })}
        </nav>
        {stages.length > 1 && (
          <nav aria-label={e.stageNav} className="nm-fade-x -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
            <Chip to={href(f, { stage: null })} active={f.stage === null}>
              {e.anyStage}
            </Chip>
            {stages.map((s) => (
              <Chip key={s} to={href(f, { stage: s })} active={f.stage === s}>
                {s}
              </Chip>
            ))}
          </nav>
        )}
      </div>

      {all.length === 0 ? (
        <StateEmpty title={e.empty} hint={e.emptyHint} />
      ) : list.length === 0 ? (
        <StateEmpty
          title={e.noMatch}
          hint={e.noMatchHint}
          action={
            filtered ? (
              <Link href="/events" className="text-sm font-medium text-accent-text hover:underline">
                {e.reset}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((t) => (
            <TournamentCard key={t.id} tournament={t} />
          ))}
        </div>
      )}
    </div>
  );
}
