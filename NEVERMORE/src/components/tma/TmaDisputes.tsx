'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { minutesLeft } from '@/features/disputes/disputes.helpers';
import type { TmaDispute, TmaDisputeGame } from '@/features/disputes/disputes.service';

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; fieldErrors?: Record<string, string> } };
type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<ApiResult<T>>;

const STATUS: Record<TmaDispute['status'], { label: string; cls: string }> = {
  open: { label: 'На рассмотрении', cls: 'bg-warn/15 text-warn' },
  accepted: { label: 'Принята', cls: 'bg-ok/15 text-ok' },
  rejected: { label: 'Отклонена', cls: 'bg-danger/15 text-danger' },
  withdrawn: { label: 'Отозвана', cls: 'bg-white/10 text-muted' },
};

/**
 * Жалобы капитана: опубликованные игры его команд за сутки («Оспорить» — пока открыто окно)
 * и история жалоб с решениями судей.
 */
export function TmaDisputes({ api, haptic }: { api: Api; haptic: (k: 'success' | 'error') => void }) {
  const [data, setData] = useState<{ games: TmaDisputeGame[]; disputes: TmaDispute[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ games: TmaDisputeGame[]; disputes: TmaDispute[] }>('/api/tma/disputes');
    if (r.ok) setData(r.data);
    else setError(r.error.message);
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <p className="mt-6 text-sm text-danger">{error}</p>;
  if (!data || (data.games.length === 0 && data.disputes.length === 0)) return null;
  return (
    <section className="mt-8 space-y-3" aria-labelledby="disputes-title">
      <h2 id="disputes-title" className="text-lg font-bold">
        Результаты и жалобы
      </h2>
      {data.games.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
          {data.games.map((g) => {
            const left = minutesLeft(g.windowEndsAt);
            return (
              <li key={g.matchId} className="space-y-2 p-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {g.groupName}, игра {g.gameNumber}
                    </p>
                    <p className="truncate text-sm text-muted">
                      {g.tournamentTitle}
                      {g.stageName ? `, ${g.stageName}` : ''} · {g.teamName}
                    </p>
                  </div>
                  {g.canDispute ? (
                    <button type="button" onClick={() => setOpen(open === g.matchId ? null : g.matchId)} className="shrink-0 rounded-xl bg-white/[0.06] px-3 py-2 text-sm font-semibold">
                      Оспорить
                    </button>
                  ) : (
                    <span className="shrink-0 text-xs text-muted">{g.blockedReason}</span>
                  )}
                </div>
                {g.canDispute && <p className="text-xs text-hi">Можно оспорить ещё {left} мин</p>}
                {open === g.matchId && (
                  <DisputeForm
                    api={api}
                    matchId={g.matchId}
                    onDone={() => {
                      haptic('success');
                      setOpen(null);
                      void load();
                    }}
                    onError={() => haptic('error')}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {data.disputes.length > 0 && (
        <ul className="space-y-2">
          {data.disputes.map((d) => (
            <li key={d.id} className="space-y-1.5 rounded-card border border-line bg-card p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS[d.status].cls}`}>{STATUS[d.status].label}</span>
                <span className="font-semibold">
                  {d.groupName}, игра {d.gameNumber}
                </span>
                <span className="text-muted">{d.teamName}</span>
              </div>
              <p className="text-muted">{d.reason}</p>
              {d.resolution && <p className="rounded-lg bg-white/[0.04] px-3 py-2">Ответ судьи: {d.resolution}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DisputeForm({ api, matchId, onDone, onError }: { api: Api; matchId: string; onDone: () => void; onError: () => void }) {
  const ids = useId();
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    form.set('matchId', matchId);
    const file = form.get('file');
    if (file instanceof File && file.size === 0) form.delete('file');
    setSending(true);
    setMessage(null);
    const r = await api<{ id: string }>('/api/tma/disputes', { method: 'POST', body: form });
    setSending(false);
    if (r.ok) onDone();
    else {
      setMessage(r.error.message);
      onError();
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-xl bg-bg/60 p-3">
      <label htmlFor={`${ids}-reason`} className="block text-sm font-semibold">
        Что не так
      </label>
      <textarea
        id={`${ids}-reason`}
        name="reason"
        required
        minLength={10}
        maxLength={1000}
        rows={3}
        placeholder="Например: мы заняли 3 место, а в таблице 5; киллов было 11"
        className="w-full rounded-xl border border-line bg-raised px-3 py-2.5 text-sm focus:border-accent focus:outline-none"
      />
      <label htmlFor={`${ids}-file`} className="block text-sm font-semibold">
        Скриншот итогов <span className="font-normal text-muted">— необязательно, но ускоряет разбор</span>
      </label>
      <input id={`${ids}-file`} name="file" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" />
      {message && (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      )}
      <button type="submit" disabled={sending} className="w-full rounded-xl bg-accent py-3 font-semibold text-white disabled:opacity-60">
        {sending ? 'Отправляем…' : 'Отправить судьям'}
      </button>
    </form>
  );
}
