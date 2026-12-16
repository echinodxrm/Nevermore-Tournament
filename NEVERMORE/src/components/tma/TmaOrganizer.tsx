'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CoverArt } from '@/components/panel/arena/CoverArt';
import { SlotMeter } from '@/components/panel/arena/SlotMeter';
import { StagePill, stagePill } from '@/components/panel/arena/StatusGlyph';
import { formatWhen } from '@/features/tma/tma-view.helpers';
import { TmaOrgCreate } from '@/components/tma/TmaOrgCreate';
import type { OrgGroup, OrgProofs, OrgSlot, OrgSlotAction, OrgStage, OrgTournament } from '@/features/tma/tma-org.helpers';
import type { JournalEvent } from '@/features/journal/journal.helpers';

/**
 * Mini App организатора: те же данные и права, что в панели, но под палец.
 * Главная → Турниры (стадии → группа → слоты) → Журнал → Пруфы. Выбранный турнир общий для вкладок.
 */

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<ApiResult<T>>;
type Haptic = (kind: 'success' | 'error') => void;
export type OrgTab = 'home' | 'tours' | 'journal' | 'proofs';

const TOUR_STATUS: Record<OrgTournament['status'], string> = { upcoming: 'Скоро', live: 'Идёт', finished: 'Завершён' };
const GROUP_STATUS: Record<string, string> = { draft: 'Готовится', collecting: 'Сбор', confirming: 'Подтверждение', ready: 'Готова', running: 'Идёт', finished: 'Сыграна' };
const TONE: Record<string, string> = { ok: 'bg-ok', info: 'bg-hi', warn: 'bg-warn', danger: 'bg-danger', muted: 'bg-white/30', gold: 'bg-gold' };

function useLoad<T>(api: Api, path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!path) return;
    setError(null);
    const r = await api<T>(path);
    if (r.ok) setData(r.data);
    else setError(r.error.message);
  }, [api, path]);
  useEffect(() => {
    setData(null);
    void reload();
  }, [reload]);
  return { data, setData, error, reload };
}

export function TmaOrganizer({
  api,
  haptic,
  tab,
  onTab,
  timeZone,
  initialCreate = null,
}: {
  api: Api;
  haptic: Haptic;
  tab: OrgTab;
  onTab: (t: OrgTab) => void;
  timeZone?: string;
  initialCreate?: 'new' | 'transfer' | null;
}) {
  const tours = useLoad<{ items: OrgTournament[] }>(api, '/api/tma/org/tournaments');
  const [creating, setCreating] = useState<'new' | 'transfer' | null>(initialCreate);
  const [tourId, setTourId] = useState<string | null>(null);
  const [groupId, setGroupId] = useState<string | null>(null);
  const current = tours.data?.items.find((t) => t.id === tourId) ?? null;

  // По умолчанию — идущий турнир, иначе самый свежий
  useEffect(() => {
    if (tourId || !tours.data?.items.length) return;
    setTourId((tours.data.items.find((t) => t.status === 'live') ?? tours.data.items[0]!).id);
  }, [tours.data, tourId]);

  const open = (id: string) => {
    setTourId(id);
    setGroupId(null);
    onTab('tours');
  };

  const created = (id: string) => {
    setCreating(null);
    setTourId(id);
    setGroupId(null);
    void tours.reload();
    onTab('tours');
  };
  const createPanel = creating && (
    <TmaOrgCreate api={api} haptic={haptic} initialMode={creating} onClose={() => setCreating(null)} onCreated={created} />
  );

  if (tours.error && !tours.data) return <LoadError message={tours.error} onRetry={() => void tours.reload()} />;
  if (!tours.data) return <Skeleton rows={3} />;
  if (!tours.data.items.length) {
    return (
      createPanel || (
        <div className="space-y-3">
          <Empty title="Турниров пока нет">Создайте первый — стадии, группы и время игр появятся сразу. Или перенесите турнир из анонса.</Empty>
          <CreateButtons onPick={setCreating} />
        </div>
      )
    );
  }

  const picker = (tab === 'journal' || tab === 'proofs' || (tab === 'tours' && !groupId)) && (
    <TourPicker items={tours.data.items} value={tourId} onChange={(id) => { setTourId(id); setGroupId(null); }} />
  );

  return (
    <div className="space-y-4">
      {tab === 'home' && (createPanel || <CreateButtons onPick={setCreating} />)}
      {tab === 'home' && <Home items={tours.data.items} onOpen={open} timeZone={timeZone} />}
      {picker}
      {tab === 'tours' && current && !groupId && <Stages api={api} tour={current} onGroup={setGroupId} timeZone={timeZone} />}
      {tab === 'tours' && current && groupId && <Group api={api} haptic={haptic} tournamentId={current.id} groupId={groupId} onBack={() => setGroupId(null)} timeZone={timeZone} />}
      {tab === 'journal' && current && <Journal api={api} tournamentId={current.id} timeZone={timeZone} />}
      {tab === 'proofs' && current && <Proofs api={api} haptic={haptic} tournamentId={current.id} timeZone={timeZone} />}
    </div>
  );
}

/* ---------------- Главная ---------------- */

function CreateButtons({ onPick }: { onPick: (m: 'new' | 'transfer') => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={() => onPick('new')} className="rounded-2xl bg-accent py-3 text-sm font-bold text-white shadow-glow active:scale-[0.99] motion-reduce:transform-none">
        ＋ Новый турнир
      </button>
      <button type="button" onClick={() => onPick('transfer')} className="rounded-2xl border border-line bg-card py-3 text-sm font-semibold active:bg-white/5">
        Перенести из анонса
      </button>
    </div>
  );
}

function Home({ items, onOpen, timeZone }: { items: OrgTournament[]; onOpen: (id: string) => void; timeZone?: string }) {
  const totals = useMemo(() => items.reduce((a, t) => ({ groups: a.groups + t.groups, teams: a.teams + t.teams }), { groups: 0, teams: 0 }), [items]);
  const active = items.filter((t) => t.status !== 'finished');
  const done = items.filter((t) => t.status === 'finished');
  return (
    <>
      <dl className="grid grid-cols-3 gap-2">
        {(
          [
            ['Турниров', active.length],
            ['Групп', totals.groups],
            ['Команд', totals.teams],
          ] as const
        ).map(([label, n], i) => (
          <div key={label} className="nm-row-in rounded-2xl border border-line bg-card px-3 py-3" style={{ ['--i' as string]: i }}>
            <dd className="font-display text-2xl font-black tabular-nums leading-none">{n}</dd>
            <dt className="mt-1.5 text-xs text-muted">{label}</dt>
          </div>
        ))}
      </dl>
      <section aria-label="Активные турниры" className="space-y-3">
        {active.map((t, i) => (
          <TourCard key={t.id} t={t} i={i} onOpen={onOpen} timeZone={timeZone} />
        ))}
      </section>
      {done.length > 0 && (
        <details className="rounded-2xl border border-line bg-card/60">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-muted">Завершённые · {done.length}</summary>
          <ul className="divide-y divide-line border-t border-line">
            {done.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => onOpen(t.id)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm">
                  <span className="truncate">{t.title}</span>
                  <span className="shrink-0 tabular-nums text-muted">{t.teams} команд</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function TourCard({ t, i, onOpen, timeZone }: { t: OrgTournament; i: number; onOpen: (id: string) => void; timeZone?: string }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(t.id)}
      className="nm-row-in nm-edge block w-full overflow-hidden rounded-[22px] text-left shadow-card active:scale-[0.99] motion-reduce:transform-none"
      style={{ ['--i' as string]: i + 3 }}
    >
      <CoverArt src={t.cover} className="min-h-[148px]">
        <div className="flex min-h-[148px] flex-col justify-between p-4">
          <span
            className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold backdrop-blur ${t.status === 'live' ? 'border-accent/60 bg-accent/20' : 'border-white/15 bg-black/30'}`}
          >
            {t.status === 'live' && <span aria-hidden className="nm-live h-1.5 w-1.5 rounded-full bg-accent" />}
            {TOUR_STATUS[t.status]}
            {!t.published && <span className="text-muted">· черновик</span>}
          </span>
          <div>
            <p className="font-display text-xl font-black leading-tight">{t.title}</p>
            <p className="mt-1 flex gap-3 text-sm text-white/75">
              <span>
                <b className="tabular-nums text-white">{t.groups}</b> групп
              </span>
              <span>
                <b className="tabular-nums text-white">{t.teams}</b> команд
              </span>
              {t.startsAt && <span>{formatWhen(t.startsAt, timeZone)}</span>}
            </p>
          </div>
        </div>
      </CoverArt>
    </button>
  );
}

function TourPicker({ items, value, onChange }: { items: OrgTournament[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
      <div className="flex w-max gap-2" role="radiogroup" aria-label="Турнир">
        {items.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={t.id === value}
            onClick={() => onChange(t.id)}
            className={`max-w-[220px] truncate rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${t.id === value ? 'border-accent bg-accent/15 text-white' : 'border-line text-muted'}`}
          >
            {t.status === 'live' && <span aria-hidden className="nm-live mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" />}
            {t.title}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Стадии и группы ---------------- */

function Stages({ api, tour, onGroup, timeZone }: { api: Api; tour: OrgTournament; onGroup: (id: string) => void; timeZone?: string }) {
  const { data, error, reload } = useLoad<{ items: OrgStage[] }>(api, `/api/tma/org/stages?t=${tour.id}`);
  if (error && !data) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton rows={2} />;
  if (!data.items.length) return <Empty title="Стадий нет">Добавьте стадии и группы в панели на сайте — здесь появятся тимлисты.</Empty>;
  return (
    <ul className="space-y-4">
      {data.items.map((s, si) => {
        const pill = stagePill(s.status, s.totals.groups, s.unscheduled);
        return (
          <li key={s.id} className="nm-row-in overflow-hidden rounded-[22px] border border-line bg-card shadow-card" style={{ ['--i' as string]: si }}>
            <CoverArt src={s.cover ?? tour.cover} className="min-h-[120px]">
              <div className="flex min-h-[120px] flex-col justify-between p-4">
                <div className="flex flex-wrap gap-1.5">
                  <StagePill {...pill} />
                  {s.isFinal && <StagePill text="Финал" tone="warn" />}
                </div>
                <div className="flex items-end justify-between gap-3">
                  <p className="font-display text-xl font-black leading-tight">{s.name}</p>
                  <p className="shrink-0 text-sm text-white/75">
                    <b className="tabular-nums text-white">{s.totals.filled}</b>/{s.totals.capacity}
                  </p>
                </div>
              </div>
            </CoverArt>
            {s.groups.length > 0 ? (
              <ul className="divide-y divide-line">
                {s.groups.map((g, gi) => (
                  <li key={g.id}>
                    <button type="button" onClick={() => onGroup(g.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-white/[0.04]">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-raised font-display text-lg font-black" aria-hidden>
                        {g.name.replace(/^группа\s*/i, '').slice(0, 2)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-semibold">{g.name}</span>
                          <span className={`shrink-0 text-sm tabular-nums ${g.filled > g.capacity ? 'text-gold' : ''}`}>
                            {g.filled}/{g.capacity}
                          </span>
                        </span>
                        <span className="mt-1.5 block">
                          <SlotMeter capacity={g.capacity} filled={g.filled} confirmed={g.confirmed} index={gi} size="sm" />
                        </span>
                        <span className="mt-1 block text-xs text-muted">
                          {GROUP_STATUS[g.status] ?? g.status}
                          {g.startsAt ? ` · ${formatWhen(g.startsAt, timeZone)}` : ' · время не задано'}
                          {g.mapName ? ` · ${g.mapName}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-sm text-muted">Групп пока нет</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Group({ api, haptic, tournamentId, groupId, onBack, timeZone }: { api: Api; haptic: Haptic; tournamentId: string; groupId: string; onBack: () => void; timeZone?: string }) {
  const { data, setData, error, reload } = useLoad<OrgGroup>(api, `/api/tma/org/group?t=${tournamentId}&g=${groupId}`);
  const [openSlot, setOpenSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  // Тимлист меняют капитаны и бот — обновляем, пока экран открыт
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !busy) void reload();
    }, 15_000);
    return () => window.clearInterval(t);
  }, [reload, busy]);

  const act = async (slot: OrgSlot, action: OrgSlotAction, done: string) => {
    setBusy(true);
    setFlash(null);
    const r = await api<OrgGroup>('/api/tma/org/group', { method: 'POST', body: { tournamentId, groupId, slotId: slot.id, action } });
    setBusy(false);
    if (r.ok) {
      setData(r.data);
      setFlash({ tone: 'ok', text: done });
      if (action === 'release') setOpenSlot(null);
      haptic('success');
    } else {
      setFlash({ tone: 'error', text: r.error.message });
      haptic('error');
    }
  };

  const back = (
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm font-semibold text-muted active:text-white">
      <span aria-hidden>‹</span> Стадии
    </button>
  );
  if (error && !data) return (<>{back}<LoadError message={error} onRetry={() => void reload()} /></>);
  if (!data) return (<>{back}<Skeleton rows={3} /></>);
  const g = data.group;

  return (
    <div className="space-y-4">
      {back}
      <div className="overflow-hidden rounded-[22px] border border-line shadow-card">
        <CoverArt src={data.cover} className="min-h-[150px]">
          <div className="flex min-h-[150px] flex-col justify-end gap-2 p-4">
            <p className="text-sm text-white/70">
              {data.stage.name}
              {g.startsAt ? ` · ${formatWhen(g.startsAt, timeZone)}` : ''}
              {g.mapName ? ` · ${g.mapName}` : ''}
            </p>
            <div className="flex items-end justify-between gap-3">
              <h2 className="font-display text-2xl font-black leading-none">{g.name}</h2>
              <p className={`text-lg font-bold tabular-nums ${data.filled > g.capacity ? 'text-gold' : ''}`}>
                {data.filled}/{g.capacity}
              </p>
            </div>
            <SlotMeter capacity={g.capacity} filled={data.filled} confirmed={data.confirmed} />
            <p className="text-xs text-white/60">
              Подтвердили {data.confirmed} · авторега со слота {g.autoSlotFrom}
            </p>
          </div>
        </CoverArt>
      </div>

      {flash && (
        <p role="status" className={`rounded-xl px-3 py-2 text-sm ${flash.tone === 'ok' ? 'bg-ok/10 text-ok' : 'bg-danger/10 text-danger'}`}>
          {flash.text}
        </p>
      )}

      <ol className="overflow-hidden rounded-2xl border border-line bg-card">
        {data.slots.map((s) => (
          <SlotRow key={s.id} slot={s} open={openSlot === s.id} canEdit={data.canEdit} busy={busy} onToggle={() => setOpenSlot((v) => (v === s.id ? null : s.id))} onAct={(a, done) => void act(s, a, done)} />
        ))}
      </ol>
      {!data.canEdit && <p className="text-xs text-muted">Только просмотр: менять слоты в этом турнире может организатор или судья с правом «Слоты».</p>}
    </div>
  );
}

function SlotRow({ slot, open, canEdit, busy, onToggle, onAct }: { slot: OrgSlot; open: boolean; canEdit: boolean; busy: boolean; onToggle: () => void; onAct: (a: OrgSlotAction, done: string) => void }) {
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [open]);
  const t = slot.team;
  const interactive = canEdit && t !== null;
  return (
    <li className={`border-b border-line last:border-0 ${slot.over ? 'bg-gold/[0.06]' : ''}`}>
      <button
        type="button"
        onClick={interactive ? onToggle : undefined}
        aria-expanded={interactive ? open : undefined}
        disabled={!interactive}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left enabled:active:bg-white/[0.04] disabled:cursor-default"
      >
        <span className={`w-7 shrink-0 text-center font-display text-base font-black tabular-nums ${t ? '' : 'text-muted/60'}`}>{slot.number}</span>
        {t ? (
          <>
            <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-raised text-xs font-bold">
              {t.logo ? <img src={t.logo} alt="" className="h-full w-full object-cover" /> : t.tag.slice(0, 3)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {slot.vip && <span className="mr-1 text-gold" title="VIP">⭐</span>}
                {t.name}
              </span>
              <span className="block truncate text-xs text-muted">
                {t.tag}
                {t.captain ? ` · ${t.captain}` : ''}
                {slot.paid ? ' · оплачено' : ''}
                {slot.progress === 'advanced' ? ' · прошла дальше' : slot.progress === 'out' ? ' · выбыла' : ''}
              </span>
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${slot.confirmed ? 'bg-ok/15 text-ok' : 'bg-white/[0.06] text-muted'}`}
            >
              {slot.confirmed ? '✓' : 'ждёт'}
            </span>
          </>
        ) : (
          <span className="flex-1 text-sm text-muted/70">свободно</span>
        )}
      </button>
      {open && t && (
        <div className="flex flex-wrap gap-2 px-3 pb-3 pl-[52px]">
          <ActionBtn busy={busy} onClick={() => onAct(slot.confirmed ? 'unconfirm' : 'confirm', slot.confirmed ? 'Подтверждение снято' : `${t.name}: участие подтверждено`)}>
            {slot.confirmed ? 'Снять подтверждение' : 'Подтвердить'}
          </ActionBtn>
          <ActionBtn busy={busy} onClick={() => onAct(slot.vip ? 'unvip' : 'vip', slot.vip ? 'VIP снят' : 'Отмечено VIP')}>
            {slot.vip ? 'Снять VIP' : '⭐ VIP'}
          </ActionBtn>
          {sure ? (
            <ActionBtn busy={busy} danger onClick={() => onAct('release', `Слот ${slot.number} освобождён`)}>
              Да, освободить слот {slot.number}
            </ActionBtn>
          ) : (
            <ActionBtn busy={busy} onClick={() => setSure(true)}>
              Освободить
            </ActionBtn>
          )}
        </div>
      )}
    </li>
  );
}

function ActionBtn({ children, onClick, busy, danger }: { children: React.ReactNode; onClick: () => void; busy: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50 ${danger ? 'bg-accent text-white' : 'border border-line bg-raised active:bg-white/10'}`}
    >
      {children}
    </button>
  );
}

/* ---------------- Журнал ---------------- */

function Journal({ api, tournamentId, timeZone }: { api: Api; tournamentId: string; timeZone?: string }) {
  const [stage, setStage] = useState<string>('');
  useEffect(() => setStage(''), [tournamentId]);
  const { data, error, reload } = useLoad<{ events: JournalEvent[]; stages: Array<{ id: string; name: string }> }>(
    api,
    `/api/tma/org/journal?t=${tournamentId}${stage ? `&s=${stage}` : ''}`,
  );
  return (
    <div className="space-y-3">
      {data && data.stages.length > 1 && (
        <select
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          aria-label="Стадия"
          className="w-full rounded-xl border border-line bg-raised px-3 py-2.5 text-sm focus:border-accent focus:outline-none"
        >
          <option value="">Весь турнир</option>
          {data.stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {error && !data ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={3} />
      ) : !data.events.length ? (
        <Empty title="Записей нет">Здесь появятся регистрации, освобождения слотов, VIP и решения по допуску.</Empty>
      ) : (
        <ol className="relative space-y-0 border-l border-line pl-4">
          {data.events.map((e) => (
            <li key={e.id} className="relative pb-3">
              <span aria-hidden className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-bg ${TONE[e.tone] ?? 'bg-white/30'}`} />
              <p className="text-sm">
                <span className="font-semibold">{e.label}</span>
                {e.teamName && (
                  <>
                    {' '}
                    — {e.teamTag ? <span className="text-muted">[{e.teamTag}] </span> : null}
                    {e.teamName}
                  </>
                )}
              </p>
              <p className="text-xs text-muted">
                {formatWhen(e.at, timeZone)}
                {e.where ? ` · ${e.where}` : ''}
                {e.slot ? ` · слот ${e.slot}` : ''}
                {e.captain ? ` · ${e.captain}` : ''}
              </p>
              {e.note && <p className="mt-0.5 text-xs text-muted">{e.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ---------------- Пруфы ---------------- */

const PROOF_STATUS = { accepted: ['Принят', 'text-ok'], rejected: ['Отклонён', 'text-danger'], pending: ['Проверяется', 'text-warn'] } as const;

function Proofs({ api, haptic, tournamentId, timeZone }: { api: Api; haptic: Haptic; tournamentId: string; timeZone?: string }) {
  const { data, setData, error, reload } = useLoad<OrgProofs>(api, `/api/tma/org/proofs?t=${tournamentId}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);

  const decide = async (rosterId: string, decision: 'accept' | 'release') => {
    setBusy(rosterId);
    const r = await api<OrgProofs>('/api/tma/org/proofs', { method: 'POST', body: { tournamentId, rosterId, decision } });
    setBusy(null);
    setSure(null);
    if (r.ok) {
      setData(r.data);
      haptic('success');
    } else haptic('error');
  };

  if (error && !data) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton rows={2} />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Составов в порядке: <b className="text-white">{data.okCount}</b>
        {data.problems.length > 0 && (
          <>
            {' '}
            · с проблемой: <b className="text-warn">{data.problems.length}</b>
          </>
        )}
      </p>
      {data.problems.length > 0 && (
        <section className="space-y-2" aria-label="Составы с проблемой">
          {data.problems.map((p) => (
            <div key={p.id} className="rounded-2xl border border-warn/40 bg-warn/[0.06] p-3">
              <p className="font-semibold">{p.team}</p>
              <p className="text-xs text-muted">
                Игроков {p.members} · {formatWhen(p.at, timeZone)}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <ActionBtn busy={busy === p.id} onClick={() => void decide(p.id, 'accept')}>
                  Принять
                </ActionBtn>
                {sure === p.id ? (
                  <ActionBtn busy={busy === p.id} danger onClick={() => void decide(p.id, 'release')}>
                    Да, освободить состав
                  </ActionBtn>
                ) : (
                  <ActionBtn busy={busy === p.id} onClick={() => setSure(p.id)}>
                    Освободить
                  </ActionBtn>
                )}
              </div>
            </div>
          ))}
        </section>
      )}
      {data.attempts.length ? (
        <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
          {data.attempts.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{a.team}</span>
                <span className="block text-xs text-muted">
                  {a.recheck ? 'Перепроверка' : 'Заявка'} · {formatWhen(a.at, timeZone)}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className={`block text-sm font-semibold ${PROOF_STATUS[a.status][1]}`}>{PROOF_STATUS[a.status][0]}</span>
                <span className="block text-xs tabular-nums text-muted">
                  {a.valid}/{a.total} · нужно {a.min}
                </span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Empty title="Проверок пока нет">Команды отправляют пруфы командой /proof в чате турнира — результаты появятся здесь.</Empty>
      )}
    </div>
  );
}

/* ---------------- Общие ---------------- */

function Skeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-28 overflow-hidden rounded-2xl bg-card">
          <div className="h-full w-1/2 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/[0.04] to-transparent" />
        </div>
      ))}
    </div>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-danger/40 bg-danger/5 p-4 text-sm">
      <p className="text-danger">{message}</p>
      <button type="button" onClick={onRetry} className="mt-3 font-semibold text-accent-text underline-offset-4 hover:underline">
        Повторить
      </button>
    </div>
  );
}

function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line p-5">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted">{children}</p>
    </div>
  );
}
