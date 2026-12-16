'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { agoRu, DEVICE_LABELS, LANGUAGE_LABELS, LFG_DEVICES, LFG_LANGUAGES, LFG_REPORT_REASONS, LFG_ROLES, REPORT_LABELS, ROLE_LABELS } from '@/features/community/lfg.schemas';
import type { MyLfgPost, TmaLfgPost } from '@/features/community/lfg.service';

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; fieldErrors?: Record<string, string> } };
type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<ApiResult<T>>;
type Haptic = (k: 'success' | 'error') => void;
type Data = { posts: TmaLfgPost[]; mine: MyLfgPost[] };

const KIND_LABEL = { player: 'Ищет команду', team: 'Ищут игроков' } as const;

/**
 * «Поиск» в Mini App: лента объявлений, отклик в одно касание (автор получит ваш ник от бота),
 * жалоба, свои объявления с откликами. Контакты в ленте не показываются.
 */
export function TmaCommunity({ api, haptic, focusId }: { api: Api; haptic: Haptic; focusId: string | null }) {
  const [view, setView] = useState<'feed' | 'mine'>('feed');
  const [kind, setKind] = useState<'' | 'player' | 'team'>('');
  const [role, setRole] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const q = new URLSearchParams();
    if (kind) q.set('kind', kind);
    if (role) q.set('role', role);
    const r = await api<Data>(`/api/tma/lfg?${q.toString()}`);
    if (r.ok) setData(r.data);
    else setError(r.error.message);
  }, [api, kind, role]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!focusId || !data) return;
    document.getElementById(`lfg-${focusId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusId, data]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1" role="tablist">
        {(
          [
            ['feed', 'Лента'],
            ['mine', `Мои${data?.mine.length ? ` · ${data.mine.length}` : ''}`],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`rounded-lg py-2 text-sm font-semibold ${view === id ? 'bg-white/10 text-white' : 'text-muted'}`}>
            {label}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      {view === 'feed' ? (
        <>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['', 'Все'],
                ['player', 'Ищут команду'],
                ['team', 'Ищут игроков'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${kind === k ? 'bg-accent text-white' : 'bg-white/[0.05] text-muted'}`}>
                {label}
              </button>
            ))}
            <select aria-label="Роль" value={role} onChange={(e) => setRole(e.target.value)} className="rounded-lg border border-line bg-raised px-2 py-1.5 text-sm">
              <option value="">Любая роль</option>
              {LFG_ROLES.filter((r) => r !== 'any').map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
          {!data ? (
            <p className="text-sm text-muted">Загружаем…</p>
          ) : data.posts.length === 0 ? (
            <div className="rounded-card border border-dashed border-line p-5">
              <p className="font-semibold">Объявлений пока нет</p>
              <p className="mt-1 text-sm text-muted">Разместите своё во вкладке «Мои» — его увидят здесь и на сайте.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {data.posts.map((p) => (
                <FeedItem key={p.id} post={p} api={api} haptic={haptic} focused={p.id === focusId} onChanged={load} />
              ))}
            </ul>
          )}
        </>
      ) : (
        <Mine data={data} api={api} haptic={haptic} onChanged={load} />
      )}
    </div>
  );
}

function Meta({ post }: { post: TmaLfgPost | MyLfgPost }) {
  return (
    <div className="flex flex-wrap gap-1.5 text-xs">
      <span className={`rounded-md px-2 py-0.5 font-semibold ${post.kind === 'team' ? 'bg-accent/15 text-accent-text' : 'bg-hi/10 text-hi'}`}>{KIND_LABEL[post.kind]}</span>
      {post.teamName && <span className="rounded-md bg-white/[0.06] px-2 py-0.5">{post.teamName}</span>}
      {post.playersNeeded && <span className="rounded-md bg-white/[0.06] px-2 py-0.5">нужно {post.playersNeeded}</span>}
      {post.roles.map((r) => (
        <span key={r} className="rounded-md bg-white/[0.06] px-2 py-0.5">
          {ROLE_LABELS[r as keyof typeof ROLE_LABELS] ?? r}
        </span>
      ))}
      {post.device && <span className="rounded-md bg-white/[0.06] px-2 py-0.5">{DEVICE_LABELS[post.device as keyof typeof DEVICE_LABELS] ?? post.device}</span>}
      <span className="rounded-md bg-white/[0.06] px-2 py-0.5">{LANGUAGE_LABELS[post.language as keyof typeof LANGUAGE_LABELS] ?? post.language}</span>
    </div>
  );
}

function FeedItem({ post: p, api, haptic, focused, onChanged }: { post: TmaLfgPost; api: Api; haptic: Haptic; focused: boolean; onChanged: () => void }) {
  const ids = useId();
  const [mode, setMode] = useState<'idle' | 'respond' | 'report'>('idle');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    const r = await api<unknown>(path, { method: 'POST', body });
    setBusy(false);
    if (r.ok) {
      haptic('success');
      setNote({ ok: true, text: done });
      setMode('idle');
      onChanged();
    } else {
      haptic('error');
      setNote({ ok: false, text: r.error.message });
    }
  };
  return (
    <li id={`lfg-${p.id}`} className={`space-y-2 rounded-card border bg-card p-4 ${focused ? 'border-accent' : 'border-line'}`}>
      <Meta post={p} />
      <p className="font-semibold leading-snug">{p.title}</p>
      {p.body && <p className="whitespace-pre-line text-sm text-white/80">{p.body}</p>}
      <p className="text-xs text-muted">
        {agoRu(p.createdAt)}
        {p.responses ? ` · откликов: ${p.responses}` : ''}
      </p>
      {note && <p className={`text-sm ${note.ok ? 'text-ok' : 'text-danger'}`}>{note.text}</p>}
      {p.mine ? (
        <p className="text-xs text-muted">Ваше объявление</p>
      ) : mode === 'respond' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const msg = String(new FormData(e.currentTarget).get('message') ?? '');
            void send('/api/tma/lfg/respond', { postId: p.id, message: msg }, 'Готово: бот отправил автору ваш ник');
          }}
          className="space-y-2"
        >
          <label htmlFor={`${ids}-m`} className="text-xs text-muted">
            Сообщение автору (необязательно). Автор получит ваш @ник от бота.
          </label>
          <textarea id={`${ids}-m`} name="message" maxLength={300} rows={2} className="w-full rounded-xl border border-line bg-raised px-3 py-2 text-sm focus:border-accent focus:outline-none" placeholder="Например: играю IGL, онлайн по вечерам" />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {busy ? 'Отправляем…' : 'Отправить отклик'}
            </button>
            <button type="button" onClick={() => setMode('idle')} className="rounded-xl bg-white/[0.06] px-4 text-sm">
              Отмена
            </button>
          </div>
        </form>
      ) : mode === 'report' ? (
        <div className="space-y-2">
          <p className="text-xs text-muted">Что не так с объявлением?</p>
          <div className="flex flex-wrap gap-2">
            {LFG_REPORT_REASONS.map((r) => (
              <button key={r} type="button" disabled={busy} onClick={() => void send('/api/tma/lfg/report', { postId: p.id, reason: r }, 'Спасибо, жалоба принята')} className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-sm">
                {REPORT_LABELS[r]}
              </button>
            ))}
            <button type="button" onClick={() => setMode('idle')} className="px-2 text-sm text-muted">
              Отмена
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {p.responded ? (
            <span className="text-sm text-ok">Вы откликнулись</span>
          ) : (
            <button type="button" onClick={() => setMode('respond')} className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white">
              Откликнуться
            </button>
          )}
          <button type="button" onClick={() => setMode('report')} className="ml-auto text-xs text-muted">
            Пожаловаться
          </button>
        </div>
      )}
    </li>
  );
}

function Mine({ data, api, haptic, onChanged }: { data: Data | null; api: Api; haptic: Haptic; onChanged: () => void }) {
  const ids = useId();
  const [kind, setKind] = useState<'player' | 'team'>('player');
  const [roles, setRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const active = data?.mine.filter((m) => m.status === 'active').length ?? 0;

  const create = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const players = f.get('playersNeeded');
    const body = {
      kind,
      title: String(f.get('title') ?? ''),
      body: String(f.get('body') ?? ''),
      roles,
      teamName: kind === 'team' ? String(f.get('teamName') ?? '') : undefined,
      playersNeeded: kind === 'team' && players ? Number(players) : null,
      device: f.get('device') ? String(f.get('device')) : null,
      language: String(f.get('language') ?? 'ru'),
    };
    setBusy(true);
    setMsg(null);
    setErrors({});
    const r = await api<{ id: string }>('/api/tma/lfg', { method: 'POST', body });
    setBusy(false);
    if (r.ok) {
      haptic('success');
      setMsg({ ok: true, text: 'Опубликовано на 14 дней' });
      (e.target as HTMLFormElement).reset();
      setRoles([]);
      onChanged();
    } else {
      haptic('error');
      setErrors(r.error.fieldErrors ?? {});
      setMsg({ ok: false, text: r.error.message });
    }
  };

  const close = async (postId: string) => {
    const r = await api<unknown>('/api/tma/lfg/close', { method: 'POST', body: { postId } });
    if (r.ok) onChanged();
  };

  return (
    <div className="space-y-5">
      {active < 3 ? (
        <form onSubmit={(e) => void create(e)} className="space-y-3 rounded-card border border-line bg-card p-4" noValidate>
          <p className="font-semibold">Новое объявление</p>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1">
            {(
              [
                ['player', 'Ищу команду'],
                ['team', 'Ищем игроков'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-lg py-2 text-sm font-semibold ${kind === k ? 'bg-accent text-white' : 'text-muted'}`}>
                {label}
              </button>
            ))}
          </div>
          <label className="block text-sm">
            <span className="font-semibold">Заголовок</span>
            <input name="title" maxLength={80} required className="mt-1 w-full rounded-xl border border-line bg-raised px-3 py-2.5 focus:border-accent focus:outline-none" placeholder={kind === 'team' ? 'Ищем снайпера на финалы' : 'Фраггер ищет команду для турниров'} />
            {errors.title && <span className="mt-1 block text-danger">{errors.title}</span>}
          </label>
          {kind === 'team' && (
            <div className="grid grid-cols-[1fr_7rem] gap-2">
              <label className="block text-sm">
                <span className="font-semibold">Команда</span>
                <input name="teamName" maxLength={48} className="mt-1 w-full rounded-xl border border-line bg-raised px-3 py-2.5 focus:border-accent focus:outline-none" />
              </label>
              <label className="block text-sm">
                <span className="font-semibold">Нужно</span>
                <select name="playersNeeded" defaultValue="1" className="mt-1 w-full rounded-xl border border-line bg-raised px-3 py-2.5">
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <fieldset>
            <legend className="text-sm font-semibold">Роли</legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {LFG_ROLES.map((r) => {
                const on = roles.includes(r);
                return (
                  <button key={r} type="button" aria-pressed={on} onClick={() => setRoles((prev) => (on ? prev.filter((x) => x !== r) : [...prev, r]))} className={`rounded-lg px-3 py-1.5 text-sm ${on ? 'bg-white/15 text-white' : 'bg-white/[0.04] text-muted'}`}>
                    {ROLE_LABELS[r]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label htmlFor={`${ids}-body`} className="block text-sm font-semibold">
            Подробнее
          </label>
          <textarea id={`${ids}-body`} name="body" maxLength={600} rows={3} className="w-full rounded-xl border border-line bg-raised px-3 py-2.5 text-sm focus:border-accent focus:outline-none" placeholder="Опыт, онлайн по МСК, в каких турнирах играли" />
          <div className="grid grid-cols-2 gap-2">
            <select name="device" aria-label="Устройство" defaultValue="" className="rounded-xl border border-line bg-raised px-3 py-2.5 text-sm">
              <option value="">Устройство — любое</option>
              {LFG_DEVICES.map((d) => (
                <option key={d} value={d}>
                  {DEVICE_LABELS[d]}
                </option>
              ))}
            </select>
            <select name="language" aria-label="Язык" defaultValue="ru" className="rounded-xl border border-line bg-raised px-3 py-2.5 text-sm">
              {LFG_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {LANGUAGE_LABELS[l]}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-muted">Контакты в объявлении не нужны: на отклик бот пришлёт вам ник откликнувшегося.</p>
          {msg && <p className={`text-sm ${msg.ok ? 'text-ok' : 'text-danger'}`}>{msg.text}</p>}
          <button type="submit" disabled={busy} className="w-full rounded-xl bg-accent py-3 font-semibold text-white disabled:opacity-60">
            {busy ? 'Публикуем…' : 'Опубликовать'}
          </button>
        </form>
      ) : (
        <p className="rounded-card border border-line bg-card p-4 text-sm text-muted">У вас 3 активных объявления — закройте одно, чтобы разместить новое.</p>
      )}

      {data?.mine.map((m) => (
        <div key={m.id} className="space-y-2 rounded-card border border-line bg-card p-4">
          <Meta post={m} />
          <p className="font-semibold">{m.title}</p>
          <p className="text-xs text-muted">
            {m.status === 'active' ? `Активно, ${agoRu(m.createdAt)}` : 'Закрыто'} · откликов: {m.responsesList.length}
          </p>
          {m.responsesList.length > 0 && (
            <ul className="space-y-1.5">
              {m.responsesList.map((r, i) => (
                <li key={i} className="rounded-lg bg-white/[0.04] px-3 py-2 text-sm">
                  {r.username ? (
                    <a href={`https://t.me/${r.username}`} className="font-semibold text-accent-text">
                      @{r.username}
                    </a>
                  ) : (
                    <span className="font-semibold">{r.name}</span>
                  )}
                  {r.message && <span className="text-muted"> — {r.message}</span>}
                </li>
              ))}
            </ul>
          )}
          {m.status === 'active' && (
            <button type="button" onClick={() => void close(m.id)} className="text-sm text-muted underline-offset-4 hover:underline">
              Закрыть объявление
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
