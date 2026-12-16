'use client';

import { useEffect, useState } from 'react';
import { clockParts, type TmaHomeBuckets, type TmaHomeTournament } from '@/features/tma/tma-home.helpers';
import { formatWhen } from '@/features/tma/tma-view.helpers';

/**
 * Главная Mini App игрока: маскот сезонной темы, живые часы в часовом поясе игрока,
 * реклама и турниры «Идут / Ждут итогов / Прошедшие». Подробности турнира открываются на сайте.
 */

type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }>;
type Ad = { id: string; title: string; subtitle: string | null; imageUrl: string | null; href: string };
type Home = TmaHomeBuckets & { theme: string; mascotUrl: string | null; ads: { home: Ad[]; tournaments: Ad[] }; site: string };

const PHASE: Record<TmaHomeTournament['phase'], { label: string; cls: string }> = {
  live: { label: 'Идут игры', cls: 'border-accent/60 bg-accent/20' },
  registration: { label: 'Регистрация', cls: 'border-ok/50 bg-ok/15 text-ok' },
  upcoming: { label: 'Скоро', cls: 'border-white/15 bg-black/40' },
  awaiting: { label: 'Ждут итогов', cls: 'border-warn/50 bg-warn/15 text-warn' },
  finished: { label: 'Завершён', cls: 'border-white/15 bg-black/40 text-white/70' },
};

function Digit({ value }: { value: string }) {
  // key = значение: при смене цифра монтируется заново и «въезжает» (nm-digit)
  return (
    <span className="relative inline-block w-[0.62em] overflow-hidden text-center">
      <span key={value} className="nm-digit">
        {value}
      </span>
    </span>
  );
}

function Clock({ timeZone }: { timeZone?: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!now) return <div className="h-[72px]" aria-hidden />;
  const c = clockParts(now, timeZone);
  return (
    <div>
      <p className="font-display text-[64px] font-black leading-none tabular-nums" aria-label={`Сейчас ${c.hh}:${c.mm}`}>
        <Digit value={c.hh[0]!} />
        <Digit value={c.hh[1]!} />
        <span className="nm-live mx-0.5 inline-block -translate-y-1 text-accent">:</span>
        <Digit value={c.mm[0]!} />
        <Digit value={c.mm[1]!} />
      </p>
      <p className="mt-1 text-sm capitalize text-white/70">
        {c.date} · {c.zone}
      </p>
    </div>
  );
}

export function TmaHome({
  api,
  timeZone,
  openUrl,
  onTimezone,
  onRegister,
}: {
  api: Api;
  timeZone?: string;
  openUrl: (url: string) => void;
  onTimezone: () => void;
  onRegister: () => void;
}) {
  const [data, setData] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<'active' | 'awaiting' | 'past'>('active');

  useEffect(() => {
    let off = false;
    void api<Home>('/api/tma/home').then((r) => {
      if (off) return;
      if (r.ok) setData(r.data);
      else setError(r.error.message);
    });
    return () => {
      off = true;
    };
  }, [api]);

  if (error && !data)
    return (
      <div className="rounded-2xl border border-danger/40 bg-danger/5 p-4 text-sm text-danger" role="alert">
        {error}
      </div>
    );

  const list = data ? data[section] : [];
  const counts = data ? { active: data.active.length, awaiting: data.awaiting.length, past: data.past.length } : null;

  return (
    <div className="space-y-5">
      {/* Герой: часы слева, маскот справа */}
      <section className="nm-edge relative isolate overflow-hidden rounded-[24px] p-5 shadow-card">
        <span aria-hidden className="nm-float pointer-events-none absolute -bottom-20 -right-10 -z-10 h-56 w-56 rounded-full bg-accent/30 blur-3xl" />
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <Clock timeZone={timeZone} />
            <button type="button" onClick={onTimezone} className="mt-2 text-xs font-semibold text-accent-text underline-offset-4 active:underline">
              {timeZone ? 'Сменить часовой пояс' : 'Время по устройству · выбрать пояс'}
            </button>
          </div>
          {data?.mascotUrl ? (
            <img src={data.mascotUrl} alt="" aria-hidden className="nm-bob -mb-5 -mr-3 h-40 w-auto shrink-0 object-contain drop-shadow-[0_18px_30px_rgba(0,0,0,0.6)]" />
          ) : null}
        </div>
        <button
          type="button"
          onClick={onRegister}
          className="mt-4 w-full rounded-2xl bg-accent py-3 text-sm font-bold text-white shadow-glow active:scale-[0.99] motion-reduce:transform-none"
        >
          Мои регистрации
        </button>
      </section>

      {data?.ads.home.map((a) => <AdCard key={a.id} ad={a} openUrl={openUrl} />)}

      <section className="space-y-3" aria-label="Турниры">
        <div role="tablist" aria-label="Раздел турниров" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-card p-1 text-sm font-semibold">
          {(
            [
              ['active', 'Идут'],
              ['awaiting', 'Ждут итогов'],
              ['past', 'Прошедшие'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              onClick={() => setSection(id)}
              className={`rounded-xl px-2 py-2 transition-colors ${section === id ? 'bg-accent text-white' : 'text-muted'}`}
            >
              {label}
              {counts && counts[id] > 0 && <span className="ml-1 tabular-nums opacity-70">{counts[id]}</span>}
            </button>
          ))}
        </div>

        {!data ? (
          <div className="space-y-3" aria-hidden>
            {[0, 1].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-[22px] bg-card" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line p-5 text-sm text-muted">
            {section === 'active' ? 'Сейчас турниров нет — загляните позже.' : section === 'awaiting' ? 'Все итоги опубликованы.' : 'Прошедших турниров пока нет.'}
          </div>
        ) : (
          <ul className="space-y-3">
            {list.map((t, i) => (
              <li key={t.slug}>
                <TourCard t={t} i={i} timeZone={timeZone} onOpen={() => openUrl(`${data.site}/events/${t.slug}`)} />
                {i === 1 && data.ads.tournaments[0] && (
                  <div className="mt-3">
                    <AdCard ad={data.ads.tournaments[0]} openUrl={openUrl} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function TourCard({ t, i, timeZone, onOpen }: { t: TmaHomeTournament; i: number; timeZone?: string; onOpen: () => void }) {
  const p = PHASE[t.phase];
  const full = t.slotsCapacity > 0 && t.slotsFilled >= t.slotsCapacity;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="nm-row-in nm-edge relative block w-full overflow-hidden rounded-[22px] text-left shadow-card active:scale-[0.99] motion-reduce:transform-none"
      style={{ ['--i' as string]: Math.min(i, 8) }}
    >
      <div className="relative min-h-[150px]">
        {t.cover ? (
          <img src={t.cover} alt="" className="nm-drift absolute inset-0 h-full w-full object-cover" loading="lazy" />
        ) : (
          <span aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgb(var(--nm-accent)/0.45),transparent_60%)]" />
        )}
        <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
        <div className="relative flex min-h-[150px] flex-col justify-between p-4">
          <span className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold backdrop-blur ${p.cls}`}>
            {t.phase === 'live' && <span aria-hidden className="nm-live h-1.5 w-1.5 rounded-full bg-accent" />}
            {p.label}
          </span>
          <div>
            <p className="font-display text-xl font-black uppercase leading-tight">{t.title}</p>
            <div className="mt-1.5 flex items-end justify-between gap-3">
              <div className="min-w-0 text-sm text-white/75">
                {t.prize && <p className="font-display text-2xl font-black leading-none text-accent-text">{t.prize}</p>}
                <p className="truncate">
                  {t.stage ?? ''}
                  {t.nextStartAt ? ` · ${formatWhen(t.nextStartAt, timeZone)}` : t.startsAt && t.phase !== 'finished' ? ` · ${formatWhen(t.startsAt, timeZone)}` : ''}
                </p>
              </div>
              {t.slotsCapacity > 0 && t.phase === 'registration' && (
                <p className="shrink-0 text-right">
                  <span className={`block font-display text-xl font-black tabular-nums leading-none ${full ? 'text-gold' : ''}`}>
                    {t.slotsFilled}/{t.slotsCapacity}
                  </span>
                  <span className="text-xs text-white/60">{full ? 'мест нет' : 'занято мест'}</span>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </button>
  );
}

function AdCard({ ad, openUrl }: { ad: Ad; openUrl: (url: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => openUrl(ad.href)}
      className="relative block w-full overflow-hidden rounded-[20px] border border-gold/35 bg-card text-left shadow-card active:scale-[0.99] motion-reduce:transform-none"
    >
      {ad.imageUrl && <img src={ad.imageUrl} alt={ad.title} className="max-h-40 w-full object-cover" loading="lazy" />}
      <span className={`flex items-center gap-3 px-4 py-3 ${ad.imageUrl ? 'absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent pt-8' : ''}`}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{ad.title}</span>
          {ad.subtitle && <span className="block truncate text-xs text-white/75">{ad.subtitle}</span>}
        </span>
        <span className="shrink-0 rounded-md bg-black/40 px-1.5 py-0.5 text-[10px] text-white/70">Реклама</span>
      </span>
    </button>
  );
}
