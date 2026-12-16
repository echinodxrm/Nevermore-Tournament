'use client';

import { useEffect, useState } from 'react';
import type { TransferPlan } from '@/features/transfer/transfer.helpers';

/**
 * Создание турнира с телефона в два касания:
 *  «Новый» — название, фонд, первый день, готовый формат (стадии и группы создаются сами);
 *  «Перенести» — вставить анонс, проверить разбор ИИ, создать черновик.
 * Опубликовать на сайте — отдельной кнопкой в панели, когда всё проверено.
 */
type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }>;
type Preset = { id: string; name: string; hint: string };

function todayMsk(): string {
  return new Date(Date.now() + 3 * 3_600_000 + 86_400_000).toISOString().slice(0, 10);
}

const input = 'w-full rounded-xl border border-line bg-raised px-3 py-2.5 text-sm focus:border-accent focus:outline-none';

export function TmaOrgCreate({
  api,
  haptic,
  onCreated,
  onClose,
  initialMode = 'new',
}: {
  api: Api;
  haptic: (k: 'success' | 'error') => void;
  onCreated: (id: string) => void;
  onClose: () => void;
  initialMode?: 'new' | 'transfer';
}) {
  const [mode, setMode] = useState<'new' | 'transfer'>(initialMode);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', prizeText: '', firstDate: todayMsk(), presetId: '', organizerUrl: '', requireProof: false });
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<TransferPlan | null>(null);

  useEffect(() => {
    void api<{ presets: Preset[] }>('/api/tma/org/create').then((r) => {
      if (r.ok) {
        setPresets(r.data.presets);
        setForm((f) => ({ ...f, presetId: f.presetId || r.data.presets[0]?.id || '' }));
      }
    });
  }, [api]);

  const done = (ok: boolean, msg?: string) => {
    setBusy(false);
    if (!ok) {
      setError(msg ?? 'Не получилось');
      haptic('error');
    } else haptic('success');
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    const r = await api<{ id: string }>('/api/tma/org/create', { method: 'POST', body: form });
    done(r.ok, r.ok ? undefined : r.error.message);
    if (r.ok) onCreated(r.data.id);
  };

  const parse = async () => {
    setBusy(true);
    setError(null);
    const r = await api<{ plan: TransferPlan }>('/api/tma/org/transfer', { method: 'POST', body: { text } });
    done(r.ok, r.ok ? undefined : r.error.message);
    if (r.ok) setPlan(r.data.plan);
  };

  const transfer = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    const r = await api<{ id: string }>('/api/tma/org/transfer', { method: 'POST', body: { plan } });
    done(r.ok, r.ok ? undefined : r.error.message);
    if (r.ok) onCreated(r.data.id);
  };

  return (
    <section className="space-y-4 rounded-[22px] border border-line bg-card p-4" aria-label="Новый турнир">
      <div className="flex items-center justify-between">
        <div role="tablist" className="flex rounded-full border border-line p-0.5 text-sm font-semibold">
          {(
            [
              ['new', 'Новый'],
              ['transfer', 'Перенести'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)} className={`rounded-full px-4 py-1.5 ${mode === id ? 'bg-accent text-white' : 'text-muted'}`}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="text-sm font-semibold text-muted">
          Закрыть
        </button>
      </div>

      {mode === 'new' ? (
        <div className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span className="text-muted">Название</span>
            <input className={input} value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="NEVERMORE CUP S1" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-sm">
              <span className="text-muted">Фонд</span>
              <input className={input} value={form.prizeText} maxLength={60} onChange={(e) => setForm({ ...form, prizeText: e.target.value })} placeholder="$150" />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted">Первый день</span>
              <input className={input} type="date" value={form.firstDate} onChange={(e) => setForm({ ...form, firstDate: e.target.value })} />
            </label>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm text-muted">Формат</legend>
            {presets.map((p) => (
              <label key={p.id} className={`flex gap-3 rounded-xl border p-3 text-sm ${form.presetId === p.id ? 'border-accent bg-accent/10' : 'border-line'}`}>
                <input type="radio" name="preset" checked={form.presetId === p.id} onChange={() => setForm({ ...form, presetId: p.id })} className="mt-0.5 h-4 w-4 accent-accent" />
                <span>
                  <span className="block font-semibold">{p.name}</span>
                  <span className="text-xs text-muted">{p.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="block space-y-1 text-sm">
            <span className="text-muted">Telegram турнира (необязательно)</span>
            <input className={input} value={form.organizerUrl} onChange={(e) => setForm({ ...form, organizerUrl: e.target.value })} placeholder="https://t.me/…" inputMode="url" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.requireProof} onChange={(e) => setForm({ ...form, requireProof: e.target.checked })} className="h-4 w-4 accent-accent" />
            Проходка дальше — только с пруфом подписки
          </label>
          <button type="button" disabled={busy || form.title.trim().length < 2 || !form.presetId} onClick={() => void create()} className="w-full rounded-2xl bg-accent py-3 text-sm font-bold text-white disabled:opacity-50">
            {busy ? 'Создаём…' : 'Создать черновик'}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {!plan ? (
            <>
              <p className="text-sm text-muted">Вставьте анонс: название, фонд, стадии, группы и время по МСК. ИИ разберёт его, вы проверите и создадите черновик. Команды и итоги не переносятся.</p>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} maxLength={12000} className={input} aria-label="Текст анонса" />
              <button type="button" disabled={busy || text.trim().length < 30} onClick={() => void parse()} className="w-full rounded-2xl bg-accent py-3 text-sm font-bold text-white disabled:opacity-50">
                {busy ? 'Разбираем…' : 'Разобрать анонс'}
              </button>
            </>
          ) : (
            <>
              <div className="rounded-2xl border border-ok/30 bg-ok/5 p-3 text-sm">
                <p className="font-semibold">{plan.title}</p>
                <p className="text-muted">{plan.prizeText ?? 'фонд не указан'}</p>
                <ul className="mt-2 space-y-0.5 text-xs text-muted">
                  {plan.stages.map((s, i) => (
                    <li key={i}>
                      {s.name}: {s.groups.length} гр. · {s.gamesCount} игр{s.advancePerGroup ? ` · проходят ${s.advancePerGroup}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPlan(null)} className="flex-1 rounded-2xl border border-line py-3 text-sm font-semibold">
                  Назад
                </button>
                <button type="button" disabled={busy} onClick={() => void transfer()} className="flex-1 rounded-2xl bg-accent py-3 text-sm font-bold text-white disabled:opacity-50">
                  {busy ? 'Создаём…' : 'Создать черновик'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
