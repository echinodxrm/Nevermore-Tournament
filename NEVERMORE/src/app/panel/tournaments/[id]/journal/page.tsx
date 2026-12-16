import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { StateEmpty } from '@/components/states/StateEmpty';
import { loadOr404, requirePageUser } from '@/features/auth/auth.guards';
import { getTournamentJournal } from '@/features/journal/journal.service';
import { filterJournal, JOURNAL_FILTERS, type JournalFilter, type JournalTone } from '@/features/journal/journal.helpers';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

const TONE: Record<JournalTone, { dot: string; text: string }> = {
  ok: { dot: 'bg-ok/15 text-ok', text: 'text-ok' },
  info: { dot: 'bg-sky-400/15 text-sky-300', text: 'text-sky-300' },
  warn: { dot: 'bg-warn/15 text-warn', text: 'text-warn' },
  danger: { dot: 'bg-danger/15 text-danger', text: 'text-danger' },
  muted: { dot: 'bg-white/5 text-muted', text: 'text-muted' },
  gold: { dot: 'bg-gold/15 text-gold', text: 'text-gold' },
};

const ICON: Record<JournalTone, string> = { ok: '✓', info: '＋', warn: '↺', danger: '✕', muted: '•', gold: '★' };

export default async function TournamentJournalPage({ params, searchParams }: { params: { id: string }; searchParams: { stage?: string; f?: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/journal`);
  const stageId = searchParams.stage && /^[0-9a-f-]{36}$/.test(searchParams.stage) ? searchParams.stage : null;
  const filter = (JOURNAL_FILTERS.find((f) => f.value === searchParams.f)?.value ?? 'all') as JournalFilter;
  const { events, stages } = await loadOr404(() => getTournamentJournal(user, params.id, stageId));
  const shown = filterJournal(events, filter);
  const href = (s: string | null, f: JournalFilter) => {
    const q = new URLSearchParams();
    if (s) q.set('stage', s);
    if (f !== 'all') q.set('f', f);
    const qs = q.toString();
    return `/panel/tournaments/${params.id}/journal${qs ? `?${qs}` : ''}`;
  };
  const chip = (active: boolean) =>
    `min-h-9 shrink-0 rounded-full px-3.5 py-1.5 text-sm transition ${active ? 'bg-white text-bg' : 'border border-line text-muted hover:text-white'}`;

  return (
    <div className="space-y-4">
      <nav aria-label="Стадия" className="-mx-1 flex gap-1.5 overflow-x-auto pb-1">
        <Link href={href(null, filter)} className={chip(stageId === null)} aria-current={stageId === null ? 'page' : undefined}>
          Весь турнир
        </Link>
        {stages.map((s) => (
          <Link key={s.id} href={href(s.id, filter)} className={chip(stageId === s.id)} aria-current={stageId === s.id ? 'page' : undefined}>
            {s.name}
          </Link>
        ))}
      </nav>
      <nav aria-label="Тип событий" className="flex flex-wrap gap-1.5">
        {JOURNAL_FILTERS.map((f) => (
          <Link key={f.value} href={href(stageId, f.value)} className={chip(filter === f.value)} aria-current={filter === f.value ? 'page' : undefined}>
            {f.label}
          </Link>
        ))}
      </nav>
      <UiCard as="section" className="p-2 sm:p-3">
        {shown.length === 0 ? (
          <StateEmpty title="Событий пока нет" hint="Здесь появятся регистрации, подтверждения и снятия — из панели, бота и Mini App." />
        ) : (
          <ol className="divide-y divide-line/60">
            {shown.map((e) => (
              <li key={e.id} className="nm-row-in flex items-start gap-3 px-2 py-3">
                <span aria-hidden className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${TONE[e.tone].dot}`}>
                  {ICON[e.tone]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-semibold">{e.teamName ?? e.label}</span>
                    <time className="shrink-0 text-xs tabular-nums text-muted" dateTime={e.at}>
                      {formatDateTime(e.at)}
                    </time>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    {e.teamName && <span className={`font-medium ${TONE[e.tone].text}`}>{e.label}</span>}
                    {e.teamTag && <span className="text-muted">[{e.teamTag}]</span>}
                    {e.slot !== null && <span className="tabular-nums text-muted">№{e.slot}</span>}
                    {e.captain && <span className="text-muted">@{e.captain}</span>}
                    {e.where && <span className="text-muted">· {e.where}</span>}
                    {e.note && <span className="text-muted">· {e.note}</span>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </UiCard>
    </div>
  );
}
