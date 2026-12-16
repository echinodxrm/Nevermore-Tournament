'use client';

import { useMemo, useState } from 'react';
import {
  MAX_STRUCTURE_STAGES,
  STRUCTURE_PRESETS,
  structureFlow,
  suggestGroups,
  type StructureRow,
} from '@/features/stages/structure-presets';

/**
 * «Мастер структуры» (поля формы). Вся форма — одна воронка: стадии сверху вниз, между ними
 * видно, сколько команд проходит и хватает ли мест. План уходит на сервер одним JSON-полем,
 * сервер проверяет его заново (zod) и сам считает даты.
 */

type Draft = { name: string; groups: string; capacity: string; advance: string; schedule: string; perSlot: string };
type Option = { value: string; label: string };

const toDraft = (r: StructureRow): Draft => ({
  name: r.name,
  groups: String(r.groups),
  capacity: String(r.capacity),
  advance: r.advancePerGroup === null ? '' : String(r.advancePerGroup),
  schedule: r.schedule,
  perSlot: String(r.perSlot),
});

const num = (v: string, min: number, max: number, fallback: number) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function toRows(drafts: readonly Draft[]): StructureRow[] {
  return drafts.map((d, i) => ({
    name: d.name.trim() || `STAGE ${i + 1}`,
    groups: num(d.groups, 1, 50, 1),
    capacity: num(d.capacity, 1, 100, 18),
    advancePerGroup: i === drafts.length - 1 ? null : num(d.advance, 1, 100, 1),
    schedule: d.schedule,
    perSlot: num(d.perSlot, 1, 10, 1),
  }));
}

function dayLabel(firstDate: string, offset: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDate)) return '—';
  const d = new Date(`${firstDate}T12:00:00+03:00`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Moscow' }).replace('.', '');
}

const inputCls =
  'min-h-10 w-full rounded-xl border border-line bg-bg/70 px-3 py-2 text-sm tabular-nums text-white outline-none transition focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30';

export function StructureWizard({ tournamentId, scheduleOptions, defaultDate }: { tournamentId: string; scheduleOptions: readonly Option[]; defaultDate: string }) {
  const [presetId, setPresetId] = useState(STRUCTURE_PRESETS[0]!.id);
  const [drafts, setDrafts] = useState<Draft[]>(() => STRUCTURE_PRESETS[0]!.rows.map(toDraft));
  const [firstDate, setFirstDate] = useState(defaultDate);
  const [reserve, setReserve] = useState('4');
  const [requireProof, setRequireProof] = useState(false);

  const rows = useMemo(() => toRows(drafts), [drafts]);
  const flow = useMemo(() => structureFlow(rows), [rows]);
  const totalGroups = rows.reduce((n, r) => n + r.groups, 0);
  const totalDays = flow.length ? flow[flow.length - 1]!.dayOffset + flow[flow.length - 1]!.days : 0;

  const plan = JSON.stringify({
    tournamentId,
    firstDate,
    reserveCount: num(reserve, 0, 50, 4),
    requireProof,
    stages: rows,
  });

  const choosePreset = (id: string) => {
    const preset = STRUCTURE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setDrafts(preset.rows.map(toDraft));
  };
  const patch = (i: number, change: Partial<Draft>) => setDrafts((all) => all.map((d, j) => (j === i ? { ...d, ...change } : d)));
  const remove = (i: number) => setDrafts((all) => all.filter((_, j) => j !== i));
  // Новая стадия встаёт перед последней (финалом)
  const addStage = () =>
    setDrafts((all) => {
      const at = Math.max(0, all.length - 1);
      const extra: Draft = { name: 'PLAYOFF', groups: '2', capacity: '18', advance: '9', schedule: 'pair:qual', perSlot: '1' };
      return [...all.slice(0, at), extra, ...all.slice(at)];
    });

  return (
    <div className="space-y-6">
      <input type="hidden" name="plan" value={plan} />

      <fieldset>
        <legend className="mb-3 text-sm font-semibold">Формат</legend>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {STRUCTURE_PRESETS.map((p) => {
            const active = p.id === presetId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => choosePreset(p.id)}
                aria-pressed={active}
                className={`group rounded-2xl border p-4 text-left transition duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  active ? 'border-accent bg-accent/[0.08] shadow-glow' : 'border-line bg-bg/40 hover:border-accent/50'
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs tabular-nums text-muted" aria-hidden>
                  {p.rows.map((r, i) => (
                    <span key={i} className="flex items-center gap-1.5">
                      {i > 0 && <span className={active ? 'text-accent-text' : ''}>›</span>}
                      <span className={`rounded-md px-1.5 py-0.5 ${active ? 'bg-accent/20 text-white' : 'bg-raised'}`}>{r.groups}</span>
                    </span>
                  ))}
                </span>
                <span className="mt-2 block text-sm font-semibold leading-snug">{p.name}</span>
                <span className="mt-1 block text-xs text-muted">{p.hint}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Первый день (МСК)</span>
          <input type="date" required value={firstDate} onChange={(e) => setFirstDate(e.target.value)} className={inputCls} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Резерв в каждую стадию</span>
          <input type="number" min={0} max={50} value={reserve} onChange={(e) => setReserve(e.target.value)} className={inputCls} />
          <span className="block text-xs text-muted">Следующие места — на случай отказов</span>
        </label>
        <label className="flex items-start gap-3 self-center rounded-2xl border border-line bg-bg/40 p-3">
          <input type="checkbox" checked={requireProof} onChange={(e) => setRequireProof(e.target.checked)} className="mt-0.5 h-5 w-5 accent-accent" />
          <span>
            <span className="block text-sm font-medium">Регистрация только с пруфом</span>
            <span className="block text-xs text-muted">Слот займёт команда с засчитанным составом</span>
          </span>
        </label>
      </div>

      <ol className="relative">
        {rows.map((row, i) => {
          const d = drafts[i]!;
          const f = flow[i]!;
          const isLast = i === rows.length - 1;
          const next = flow[i + 1];
          const nextRow = rows[i + 1];
          return (
            <li key={i} className="relative">
              <div className="rounded-2xl border border-line bg-bg/40 p-4 transition-colors duration-300 hover:border-line/80">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    aria-hidden
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-black ${isLast ? 'bg-accent text-white' : 'border border-accent/50 text-accent-text'}`}
                  >
                    {isLast ? '★' : i + 1}
                  </span>
                  <input
                    aria-label={`Название стадии ${i + 1}`}
                    value={d.name}
                    maxLength={40}
                    onChange={(e) => patch(i, { name: e.target.value })}
                    className="min-w-0 flex-1 border-b border-transparent bg-transparent text-lg font-black uppercase tracking-tight outline-none transition focus:border-accent"
                  />
                  <span className="text-xs tabular-nums text-muted">
                    {dayLabel(firstDate, f.dayOffset)}
                    {f.days > 1 ? ` – ${dayLabel(firstDate, f.dayOffset + f.days - 1)}` : ''} · {f.days} дн.
                  </span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => remove(i)}
                      className="rounded-lg px-2 py-1 text-sm text-muted transition hover:bg-danger/10 hover:text-danger"
                      aria-label={`Убрать стадию ${d.name}`}
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="mt-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,7rem))_minmax(0,1fr)_minmax(0,7rem)]">
                  <label className="space-y-1">
                    <span className="text-xs text-muted">Групп</span>
                    <input type="number" min={1} max={50} value={d.groups} onChange={(e) => patch(i, { groups: e.target.value })} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-muted">Мест в группе</span>
                    <input type="number" min={1} max={100} value={d.capacity} onChange={(e) => patch(i, { capacity: e.target.value })} className={inputCls} />
                  </label>
                  {isLast ? (
                    <div className="space-y-1">
                      <span className="text-xs text-muted">Проходят</span>
                      <p className="flex min-h-10 items-center text-sm text-muted">финал</p>
                    </div>
                  ) : (
                    <label className="space-y-1">
                      <span className="text-xs text-muted">Проходят дальше</span>
                      <input type="number" min={1} max={100} value={d.advance} title="Сколько команд из каждой группы проходит в следующую стадию" onChange={(e) => patch(i, { advance: e.target.value })} className={inputCls} />
                    </label>
                  )}
                  <label className="space-y-1">
                    <span className="text-xs text-muted">Расписание</span>
                    <select value={d.schedule} onChange={(e) => patch(i, { schedule: e.target.value })} className={inputCls}>
                      {scheduleOptions.map((o) => (
                        <option key={o.value} value={o.value} className="bg-card">
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-muted">Лобби разом</span>
                    <input type="number" min={1} max={10} value={d.perSlot} title="Сколько групп играют одновременно (параллельные лобби)" onChange={(e) => patch(i, { perSlot: e.target.value })} className={inputCls} />
                  </label>
                </div>
                <p className="mt-3 text-xs tabular-nums text-muted">
                  {i === 0 ? `Мест в стадии: ${f.seats}` : `Приходят ${f.incoming} · мест ${f.seats}`}
                </p>
              </div>

              {!isLast && next && nextRow && (
                <div className="relative flex min-h-16 items-center py-2 pl-[1.95rem]" aria-live="polite">
                  <span aria-hidden className="absolute bottom-0 left-[1.95rem] top-0 w-px bg-gradient-to-b from-accent/70 to-accent/20" />
                  <div className="ml-5 flex flex-wrap items-center gap-2 text-sm">
                    <span className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-semibold tabular-nums text-white">
                      ↓ {f.outgoing} команд проходят
                    </span>
                    {next.warning ? (
                      <>
                        <span className={next.incoming > next.seats ? 'text-warn' : 'text-muted'}>{next.warning}</span>
                        {next.incoming > next.seats && (
                          <button
                            type="button"
                            onClick={() => patch(i + 1, { groups: String(suggestGroups(next.incoming, nextRow.capacity)) })}
                            className="rounded-lg border border-warn/40 px-2 py-0.5 text-xs font-semibold text-warn transition hover:bg-warn/10"
                          >
                            Сделать {suggestGroups(next.incoming, nextRow.capacity)} гр.
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="text-ok">мест ровно</span>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-sm">
        {rows.length < MAX_STRUCTURE_STAGES ? (
          <button type="button" onClick={addStage} className="font-semibold text-accent-text underline-offset-4 hover:underline">
            + Добавить стадию перед финалом
          </button>
        ) : (
          <span className="text-muted">Максимум {MAX_STRUCTURE_STAGES} стадий</span>
        )}
        <span className="tabular-nums text-muted">
          Будет создано: {rows.length} стад. · {totalGroups} гр. · {totalDays} дн.
        </span>
      </div>
    </div>
  );
}
