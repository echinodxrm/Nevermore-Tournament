'use client';

import { TmaDisputes } from '@/components/tma/TmaDisputes';
import { TmaCommunity } from '@/components/tma/TmaCommunity';
import { TmaOrganizer, type OrgTab } from '@/components/tma/TmaOrganizer';
import { TmaHome } from '@/components/tma/TmaHome';
import { useCallback, useEffect, useRef, useState } from 'react';
import { parseTmaStartParam, TMA_TIMEZONES } from '@/features/tma/tma-player.schemas';
import { formatWhen, registrationStatus, slotPips, untilText } from '@/features/tma/tma-view.helpers';
import type { TmaGroup, TmaMatch, TmaProfile, TmaRegistration } from '@/features/tma/tma-player.service';

/**
 * Mini App игрока/капитана (E.5). Токен сессии живёт только в памяти вкладки (SEC-22):
 * при перезапуске приложение заново проверяет initData. initDataUnsafe не используется.
 */

type TelegramWebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: { notificationOccurred: (kind: 'success' | 'error' | 'warning') => void; selectionChanged: () => void };
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

type Tab = 'home' | 'reg' | 'matches' | 'lfg' | 'profile';
type Phase = { kind: 'boot' } | { kind: 'outside' } | { kind: 'error'; message: string } | { kind: 'ready' };
type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; fieldErrors?: Record<string, string> } };

const BG = '#0B0708';

/**
 * Запасной путь: Telegram передаёт initData и в адресе (#tgWebAppData=…). Если скрипт telegram.org
 * не загрузился (бывает в Telegram Desktop и при медленной сети), вход всё равно проходит:
 * подпись initData сервер проверяет одинаково.
 */
function fallbackFromHash(): TelegramWebApp | null {
  try {
    const data = new URLSearchParams(window.location.hash.slice(1)).get('tgWebAppData');
    if (!data) return null;
    return { initData: data, ready: () => {}, expand: () => {}, openLink: (url) => void window.open(url, '_blank', 'noopener') };
  } catch {
    return null;
  }
}

function waitForTelegram(timeoutMs: number): Promise<TelegramWebApp | null> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      const app = window.Telegram?.WebApp;
      if (app?.initData) return resolve(app);
      if (Date.now() - started > timeoutMs) return resolve(fallbackFromHash() ?? app ?? null);
      window.setTimeout(tick, 50);
    };
    tick();
  });
}

export function TmaApp({ botUsername }: { botUsername: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'boot' });
  const [tab, setTab] = useState<Tab>('home');
  // Режим организатора — только если Telegram привязан к аккаунту панели (проверяет сервер на каждом запросе)
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [mode, setMode] = useState<'player' | 'org'>('player');
  const [orgTab, setOrgTab] = useState<OrgTab>('home');
  const [orgCreate, setOrgCreate] = useState<'new' | 'transfer' | null>(null);
  const [firstName, setFirstName] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [lfgFocus, setLfgFocus] = useState<string | null>(null);
  const [timeZone, setTimeZone] = useState<string | undefined>(undefined);
  const token = useRef<string | null>(null);
  const isOrganizerRef = useRef(false);
  const webApp = useRef<TelegramWebApp | null>(null);

  const signIn = useCallback(async (): Promise<boolean> => {
    const app = webApp.current;
    if (!app?.initData) return false;
    const res = await fetch('/api/tma/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ initData: app.initData }),
    });
    const json = (await res.json().catch(() => null)) as ApiResult<{ token: string; startParam: string | null; user: { firstName: string }; panel: { role: string } | null }> | null;
    if (!json?.ok) {
      setPhase({ kind: 'error', message: json && !json.ok ? json.error.message : 'Сервер не отвечает' });
      return false;
    }
    token.current = json.data.token;
    setFirstName(json.data.user.firstName);
    const start = parseTmaStartParam(json.data.startParam);
    if (json.data.panel && !isOrganizerRef.current) {
      isOrganizerRef.current = true;
      setIsOrganizer(true);
      // Ссылка из приглашения или поиска команды открывает режим игрока, иначе — организатора
      if (!start || start.kind === 'org') setMode('org');
      // /newtour и /transfer в боте открывают сразу экран создания
      if (start?.kind === 'org') setOrgCreate(start.action);
    }
    if (start?.kind === 'reg') {
      setFocusId((prev) => prev ?? start.qualificationId);
      setTab('reg');
    }
    if (start?.kind === 'lfg') {
      setLfgFocus(start.postId);
      setTab('lfg');
    }
    return true;
  }, []);

  /** Запрос с Bearer-токеном; при истёкшей сессии — один повторный вход по initData. */
  const api = useCallback(
    async <T,>(path: string, init?: { method?: string; body?: unknown }): Promise<ApiResult<T>> => {
      const send = () =>
        fetch(path, {
          method: init?.method ?? 'GET',
          // FormData (скриншот жалобы) уходит как multipart — заголовок с границей ставит браузер
          headers: { authorization: `Bearer ${token.current ?? ''}`, ...(init?.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json' } : {}) },
          body: init?.body instanceof FormData ? init.body : init?.body ? JSON.stringify(init.body) : undefined,
        });
      try {
        let res = await send();
        if (res.status === 401 && (await signIn())) res = await send();
        const json = (await res.json().catch(() => null)) as ApiResult<T> | null;
        return json ?? { ok: false, error: { code: 'internal', message: 'Сервер вернул пустой ответ' } };
      } catch {
        return { ok: false, error: { code: 'network', message: 'Нет соединения. Проверьте интернет и попробуйте ещё раз' } };
      }
    },
    [signIn],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const app = await waitForTelegram(6000);
      if (cancelled) return;
      if (!app?.initData) return setPhase({ kind: 'outside' });
      webApp.current = app;
      app.ready();
      app.expand();
      app.setHeaderColor?.(BG);
      app.setBackgroundColor?.(BG);
      if (!(await signIn())) return;
      setPhase({ kind: 'ready' });
      const r = await api<{ profile: TmaProfile }>('/api/tma/profile');
      if (!cancelled && r.ok) setTimeZone(r.data.profile.timezone);
    })();
    return () => {
      cancelled = true;
    };
  }, [signIn, api]);

  const haptic = useCallback((kind: 'success' | 'error') => webApp.current?.HapticFeedback?.notificationOccurred(kind), []);
  const clearFocus = useCallback(() => setFocusId(null), []);

  if (phase.kind === 'boot') {
    return (
      <Shell>
        <div className="flex flex-1 items-center justify-center" role="status">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden />
          <span className="sr-only">Загрузка</span>
        </div>
      </Shell>
    );
  }
  if (phase.kind === 'outside') {
    return (
      <Shell>
        <Notice title="Откройте через Telegram">
          Это приложение работает внутри Telegram: так мы точно знаем, что вы — капитан своей команды.
          <a href={`https://t.me/${botUsername}`} className="mt-4 inline-flex rounded-xl bg-accent px-4 py-2.5 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hi">
            Открыть бота @{botUsername}
          </a>
        </Notice>
      </Shell>
    );
  }
  if (phase.kind === 'error') {
    return (
      <Shell>
        <Notice title="Не удалось войти">{phase.message}. Закройте приложение и откройте его снова из чата с ботом.</Notice>
      </Shell>
    );
  }

  const openUrl = (url: string) => {
    const app = webApp.current;
    if (/^https:\/\/t\.me\//.test(url) && app?.openTelegramLink) app.openTelegramLink(url);
    else if (app?.openLink) app.openLink(url);
    else window.open(url, '_blank', 'noopener');
  };
  const select = (fn: () => void) => {
    webApp.current?.HapticFeedback?.selectionChanged();
    fn();
  };
  const org = isOrganizer && mode === 'org';
  const tabs: ReadonlyArray<readonly [string, string, () => void, boolean]> = org
    ? (
        [
          ['home', 'Главная'],
          ['tours', 'Турниры'],
          ['journal', 'Журнал'],
          ['proofs', 'Пруфы'],
        ] as const
      ).map(([id, label]) => [id, label, () => setOrgTab(id), orgTab === id] as const)
    : (
        [
          ['home', 'Главная'],
          ['reg', 'Заявки'],
          ['matches', 'Матчи'],
          ['lfg', 'Поиск'],
          ['profile', 'Профиль'],
        ] as const
      ).map(([id, label]) => [id, label, () => setTab(id), tab === id] as const);
  const title = org
    ? orgTab === 'home'
      ? 'Организатор'
      : orgTab === 'tours'
        ? 'Тимлисты'
        : orgTab === 'journal'
          ? 'Журнал'
          : 'Пруфы'
    : tab === 'home'
      ? 'NEVERMORE'
      : tab === 'reg'
      ? 'Регистрация'
      : tab === 'matches'
        ? 'Мои матчи'
        : tab === 'lfg'
          ? 'Поиск команды'
          : 'Профиль';

  return (
    <Shell>
      <header className="relative overflow-hidden px-4 pb-3 pt-5">
        <span aria-hidden className="nm-float pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-accent/20 blur-3xl" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-muted">{firstName ? `${firstName}, привет` : 'Привет'}</p>
            <h1 className="text-[1.65rem] font-bold leading-tight tracking-tight">{title}</h1>
          </div>
          {isOrganizer && (
            <div role="radiogroup" aria-label="Режим" className="mt-1 flex shrink-0 rounded-full border border-line bg-card p-0.5 text-xs font-semibold">
              {(
                [
                  ['org', 'Орг'],
                  ['player', 'Игрок'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={mode === id}
                  onClick={() => select(() => setMode(id))}
                  className={`rounded-full px-3 py-1.5 transition-colors ${mode === id ? 'bg-accent text-white' : 'text-muted'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>
      <main id="main" className="flex-1 px-4 pb-28">
        {org ? (
          <TmaOrganizer api={api} haptic={haptic} tab={orgTab} onTab={setOrgTab} timeZone={timeZone} initialCreate={orgCreate} />
        ) : (
          <>
            {tab === 'home' && (
              <TmaHome
                api={api}
                timeZone={timeZone}
                openUrl={openUrl}
                onTimezone={() => setTab('profile')}
                onRegister={() => setTab('reg')}
              />
            )}
            {tab === 'reg' && <RegistrationsTab api={api} haptic={haptic} focusId={focusId} onFocused={clearFocus} timeZone={timeZone} />}
            {tab === 'matches' && <MatchesTab api={api} timeZone={timeZone} haptic={haptic} />}
            {tab === 'lfg' && <TmaCommunity api={api} haptic={haptic} focusId={lfgFocus} />}
            {tab === 'profile' && <ProfileTab api={api} haptic={haptic} onTimezone={setTimeZone} />}
          </>
        )}
      </main>
      <nav
        aria-label="Разделы"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 backdrop-blur"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 8px)' }}
      >
        <div className={`mx-auto grid max-w-xl ${tabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4'}`}>
          {tabs.map(([id, label, go, active]) => (
            <button
              key={id}
              type="button"
              onClick={() => select(go)}
              aria-current={active ? 'page' : undefined}
              className={`relative py-3 ${tabs.length === 5 ? 'text-[13px]' : 'text-sm'} font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-hi ${active ? 'text-white' : 'text-muted'}`}
            >
              {active && <span aria-hidden className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-accent" />}
              {label}
            </button>
          ))}
        </div>
      </nav>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-[100dvh] max-w-xl flex-col bg-bg">{children}</div>;
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col justify-center px-6">
      <h1 className="text-2xl font-bold">{title}</h1>
      <div className="mt-2 flex flex-col items-start text-muted">{children}</div>
    </div>
  );
}

type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<ApiResult<T>>;
type Haptic = (kind: 'success' | 'error') => void;

function useLoad<T>(api: Api, path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setError(null);
    const r = await api<T>(path);
    if (r.ok) setData(r.data);
    else setError(r.error.message);
  }, [api, path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, setData, error, reload };
}

function Skeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-36 overflow-hidden rounded-card bg-card">
          <div className="h-full w-1/2 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/[0.04] to-transparent" />
        </div>
      ))}
    </div>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-card border border-danger/40 bg-danger/5 p-4 text-sm">
      <p className="text-danger">{message}</p>
      <button type="button" onClick={onRetry} className="mt-3 font-semibold text-accent-text underline-offset-4 hover:underline">
        Повторить
      </button>
    </div>
  );
}

/* ---------------- Регистрация ---------------- */

function RegistrationsTab({ api, haptic, focusId, onFocused, timeZone }: { api: Api; haptic: Haptic; focusId: string | null; onFocused: () => void; timeZone?: string }) {
  const { data, setData, error, reload } = useLoad<{ items: TmaRegistration[] }>(api, '/api/tma/registrations');
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; text: string; tone: 'ok' | 'error' } | null>(null);

  useEffect(() => {
    if (!data || !focusId) return;
    document.getElementById(`reg-${focusId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const t = window.setTimeout(onFocused, 2400);
    return () => window.clearTimeout(t);
  }, [data, focusId, onFocused]);

  // Занятость меняется у всех капитанов одновременно — обновляем, пока вкладка открыта.
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 20_000);
    return () => window.clearInterval(t);
  }, [reload]);

  const act = async (id: string, path: string, body: unknown, okText: (d: { groupName?: string | null }) => string) => {
    setBusy(id);
    setFlash(null);
    const r = await api<{ items: TmaRegistration[]; groupName?: string | null }>(path, { method: 'POST', body });
    setBusy(null);
    if (r.ok) {
      setData({ items: r.data.items });
      setFlash({ id, text: okText(r.data), tone: 'ok' });
      haptic('success');
    } else {
      setFlash({ id, text: r.error.message, tone: 'error' });
      haptic('error');
      void reload();
    }
  };

  if (error && !data) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton />;
  if (data.items.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line p-5">
        <p className="font-semibold">Приглашений пока нет</p>
        <p className="mt-1 text-sm text-muted">
          Когда организатор переведёт вашу команду в следующую стадию, приглашение появится здесь и придёт в личку от бота.
          Регистрирует команду капитан, указанный у организатора.
        </p>
      </div>
    );
  }
  return (
    <ul className="space-y-4">
      {data.items.map((item) => (
        <RegistrationCard
          key={item.qualificationId}
          item={item}
          timeZone={timeZone}
          focused={item.qualificationId === focusId}
          busy={busy === item.qualificationId}
          flash={flash?.id === item.qualificationId ? flash : null}
          onPick={(group) =>
            void act(item.qualificationId, '/api/tma/registrations', { qualificationId: item.qualificationId, groupId: group.id }, (d) => `Слот закреплён: ${d.groupName ?? group.name}`)
          }
          onDecline={() => void act(item.qualificationId, '/api/tma/registrations/decline', { qualificationId: item.qualificationId }, () => 'Отказ принят — слот передан резерву')}
        />
      ))}
    </ul>
  );
}

function RegistrationCard({
  item,
  timeZone,
  focused,
  busy,
  flash,
  onPick,
  onDecline,
}: {
  item: TmaRegistration;
  timeZone?: string;
  focused: boolean;
  busy: boolean;
  flash: { text: string; tone: 'ok' | 'error' } | null;
  onPick: (group: TmaGroup) => void;
  onDecline: () => void;
}) {
  const [confirmDecline, setConfirmDecline] = useState(false);
  const status = registrationStatus(item.status, item.reserveOrder);
  const canPick = item.windowOpen && item.status !== 'reserve' && !busy;
  const until = untilText(item.deadline);
  const toneClass = status.tone === 'ok' ? 'text-ok' : status.tone === 'warn' ? 'text-warn' : 'text-muted';

  return (
    <li
      id={`reg-${item.qualificationId}`}
      className={`scroll-mt-4 rounded-card border bg-card p-4 shadow-card transition-[border-color,box-shadow] duration-500 ${focused ? 'border-accent shadow-glow' : 'border-line'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted">{item.tournamentTitle}</p>
          <p className="mt-0.5 text-lg font-bold leading-snug">
            <span className="mr-2 rounded-md bg-raised px-1.5 py-0.5 font-mono text-[0.8em] text-hi">{item.teamTag}</span>
            {item.teamName}
          </p>
          <p className="text-sm text-muted">Стадия: {item.stageName}</p>
        </div>
        <span className={`shrink-0 pt-1 text-sm font-semibold ${toneClass}`}>{status.label}</span>
      </div>

      {item.deadline && (
        <p className="mt-3 text-sm">
          <span className="text-muted">Ответить до </span>
          <span className="font-semibold">{formatWhen(item.deadline, timeZone)}</span>
          {until && <span className={until === 'срок истёк' ? 'text-danger' : 'text-muted'}> — {until}</span>}
        </p>
      )}
      {!item.windowOpen && item.status !== 'reserve' && <p className="mt-2 text-sm text-warn">Окно регистрации сейчас закрыто — выбрать группу нельзя.</p>}
      {item.status === 'reserve' && (
        <p className="mt-2 text-sm text-muted">Если кто-то откажется или не успеет, место перейдёт вам — бот пришлёт приглашение.</p>
      )}

      {item.groups.length > 0 && (
        <fieldset className="mt-4" disabled={!canPick}>
          <legend className="mb-2 text-sm text-muted">{item.status === 'reserve' ? 'Группы стадии' : item.currentGroupId ? 'Ваша группа — можно сменить, пока открыто окно' : 'Выберите группу'}</legend>
          <div className="space-y-2">
            {item.groups.map((g) => (
              <GroupOption key={g.id} group={g} timeZone={timeZone} current={g.id === item.currentGroupId} disabled={!canPick} onPick={() => onPick(g)} />
            ))}
          </div>
        </fieldset>
      )}

      {flash && (
        <p role="status" className={`mt-3 rounded-xl px-3 py-2 text-sm ${flash.tone === 'ok' ? 'bg-ok/10 text-ok' : 'bg-danger/10 text-danger'}`}>
          {flash.text}
        </p>
      )}

      {item.status !== 'reserve' && item.windowOpen && (
        <div className="mt-4 border-t border-line pt-3">
          {confirmDecline ? (
            <div className="space-y-2">
              <p className="text-sm">Слот освободится и перейдёт первой команде из резерва. Вернуться будет нельзя.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmDecline(false);
                    onDecline();
                  }}
                  className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Отказаться от стадии
                </button>
                <button type="button" onClick={() => setConfirmDecline(false)} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold">
                  Оставить
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDecline(true)} className="text-sm text-muted underline-offset-4 hover:text-white hover:underline">
              Команда не сможет сыграть
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function GroupOption({ group, timeZone, current, disabled, onPick }: { group: TmaGroup; timeZone?: string; current: boolean; disabled: boolean; onPick: () => void }) {
  const pips = slotPips(group.filled, group.capacity);
  const full = group.filled >= group.capacity && !current;
  const free = Math.max(0, group.capacity - group.filled);
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled || full || current}
      aria-pressed={current}
      className={`w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hi ${
        current ? 'border-accent bg-accent/10' : full ? 'border-line bg-bg/40 opacity-60' : 'border-line bg-raised enabled:hover:border-accent/60 enabled:active:bg-accent/10'
      } disabled:cursor-default`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">
          {current && <span aria-hidden>✓ </span>}
          {group.name}
        </span>
        <span className="text-sm tabular-nums text-muted">{formatWhen(group.startsAt, timeZone)}</span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        {pips.mode === 'pips' ? (
          <span className="flex flex-1 flex-wrap gap-[3px]" aria-hidden>
            {pips.cells.map((taken, i) => (
              <span key={i} className={`h-2.5 w-2.5 rounded-[3px] ${taken ? 'bg-accent' : 'bg-line'}`} />
            ))}
          </span>
        ) : (
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
            <span className="block h-full bg-accent" style={{ width: `${pips.percent}%` }} />
          </span>
        )}
        <span className={`shrink-0 text-sm tabular-nums ${pips.overflow > 0 ? 'text-warn' : ''}`} title={pips.overflow > 0 ? 'Перевес: организатор добавил команду сверх мест' : undefined}>
          {group.filled}/{group.capacity}
        </span>
      </div>
      <span className="sr-only">
        {current ? 'Ваша группа. ' : full ? 'Мест нет. ' : `Свободно мест: ${free}. `}
      </span>
      {full && <p className="mt-1 text-xs text-muted">Мест нет</p>}
    </button>
  );
}

/* ---------------- Матчи ---------------- */

const GROUP_STATUS: Record<string, string> = {
  draft: 'Готовится',
  collecting: 'Сбор команд',
  confirming: 'Подтверждение',
  ready: 'Готова к старту',
  running: 'Идёт игра',
};

function MatchesTab({ api, timeZone, haptic }: { api: Api; timeZone?: string; haptic: Haptic }) {
  return (
    <>
      <MatchesList api={api} timeZone={timeZone} />
      <TmaDisputes api={api} haptic={haptic} />
    </>
  );
}

function MatchesList({ api, timeZone }: { api: Api; timeZone?: string }) {
  const { data, error, reload } = useLoad<{ items: TmaMatch[] }>(api, '/api/tma/matches');
  if (error && !data) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton rows={3} />;
  if (data.items.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line p-5">
        <p className="font-semibold">Ближайших игр нет</p>
        <p className="mt-1 text-sm text-muted">Здесь появятся группы, в которых стоят ваши команды. Данные лобби бот пришлёт в личку перед стартом.</p>
      </div>
    );
  }
  return (
    <ol className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
      {data.items.map((m) => (
        <li key={`${m.groupId}:${m.slotNumber}`} className="flex gap-4 p-4">
          <div className="w-16 shrink-0 text-center">
            <p className="text-xl font-bold tabular-nums leading-none">{m.startsAt ? new Date(m.startsAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone }) : '—'}</p>
            <p className="mt-1 text-xs text-muted">{m.startsAt ? new Date(m.startsAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone }) : 'уточняется'}</p>
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{m.groupName}</span>
              <span className={`text-xs ${m.status === 'running' ? 'text-accent-text' : 'text-muted'}`}>
                {m.status === 'running' && <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent align-middle" aria-hidden />}
                {GROUP_STATUS[m.status] ?? ''}
              </span>
            </p>
            <p className="truncate text-sm text-muted">
              {m.tournamentSlug ? (
                <a href={`/events/${m.tournamentSlug}`} target="_blank" rel="noreferrer" className="hover:text-white">
                  {m.tournamentTitle}
                </a>
              ) : (
                m.tournamentTitle
              )}
              {m.stageName ? `, ${m.stageName}` : ''}
            </p>
            <p className="mt-1 text-sm">
              {m.teamName} <span className="text-muted">— слот {m.slotNumber}</span>
              {m.mapName && <span className="text-muted">, {m.mapName}</span>}
            </p>
            {m.ticketPath && (
              <a href={m.ticketPath} target="_blank" rel="noreferrer" className="mt-2 inline-flex rounded-lg bg-white/[0.06] px-3 py-1.5 text-sm font-semibold hover:bg-white/10">
                🎟 Билет команды
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/* ---------------- Профиль ---------------- */

function ProfileTab({ api, haptic, onTimezone }: { api: Api; haptic: Haptic; onTimezone: (tz: string) => void }) {
  const { data, setData, error, reload } = useLoad<{ profile: TmaProfile }>(api, '/api/tma/profile');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  if (error && !data) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton rows={1} />;
  const p = data.profile;
  const zones = TMA_TIMEZONES.some((z) => z.id === p.timezone) ? TMA_TIMEZONES : [{ id: p.timezone, label: p.timezone }, ...TMA_TIMEZONES];

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setMessage(null);
    setFieldErrors({});
    const r = await api<{ profile: TmaProfile }>('/api/tma/profile', {
      method: 'PUT',
      body: {
        gameNick: String(form.get('gameNick') ?? ''),
        pubgId: String(form.get('pubgId') ?? ''),
        publicDisplayName: String(form.get('publicDisplayName') ?? ''),
        timezone: String(form.get('timezone') ?? 'Europe/Moscow'),
        notifications: form.get('notifications') === 'on',
      },
    });
    setSaving(false);
    if (r.ok) {
      setData(r.data);
      onTimezone(r.data.profile.timezone);
      setMessage({ tone: 'ok', text: 'Профиль сохранён' });
      haptic('success');
    } else {
      setFieldErrors(r.error.fieldErrors ?? {});
      // Ошибка поля показывается под полем — общий текст только для остальных случаев
      if (!r.error.fieldErrors) setMessage({ tone: 'error', text: r.error.message });
      haptic('error');
    }
  };

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
      <Field label="Игровой ник" name="gameNick" defaultValue={p.gameNick} maxLength={32} error={fieldErrors.gameNick} hint="Как в PUBG Mobile — по нему проверяются пруфы и подбираются результаты" />
      <Field label="PUBG ID" name="pubgId" defaultValue={p.pubgId} inputMode="numeric" pattern="[0-9]*" maxLength={15} error={fieldErrors.pubgId} hint="Цифры из профиля в игре, 5–15 знаков" />
      <Field label="Имя на сайте" name="publicDisplayName" defaultValue={p.publicDisplayName} maxLength={32} error={fieldErrors.publicDisplayName} hint="Видно в составах и рейтингах. Пусто — покажем игровой ник" />
      <label className="block">
        <span className="text-sm font-semibold">Часовой пояс</span>
        <select name="timezone" defaultValue={p.timezone} className="mt-1.5 w-full rounded-xl border border-line bg-raised px-3 py-2.5 focus:border-accent focus:outline-none">
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.label}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-muted">В этом поясе приложение показывает время игр и дедлайны</span>
        {fieldErrors.timezone && <span className="mt-1 block text-sm text-danger">{fieldErrors.timezone}</span>}
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="notifications" defaultChecked={p.notifications} className="mt-0.5 h-5 w-5 accent-accent" />
        <span>
          <span className="block text-sm font-semibold">Рассылки организаторов</span>
          <span className="block text-xs text-muted">Напоминания и объявления турниров, где играет ваша команда. Приглашения на регистрацию и ID лобби приходят всегда.</span>
        </span>
      </label>
      {message && (
        <p role="status" className={`rounded-xl px-3 py-2 text-sm ${message.tone === 'ok' ? 'bg-ok/10 text-ok' : 'bg-danger/10 text-danger'}`}>
          {message.text}
        </p>
      )}
      <button type="submit" disabled={saving} className="w-full rounded-xl bg-accent py-3 font-semibold text-white transition-colors hover:bg-accent-strong disabled:opacity-60">
        {saving ? 'Сохраняем…' : 'Сохранить профиль'}
      </button>
    </form>
  );
}

function Field({
  label,
  name,
  defaultValue,
  hint,
  error,
  ...rest
}: { label: string; name: string; defaultValue: string | null; hint?: string; error?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'defaultValue' | 'name'>) {
  const hintId = `${name}-hint`;
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <input
        name={name}
        defaultValue={defaultValue ?? ''}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint ? hintId : undefined}
        className={`mt-1.5 w-full rounded-xl border bg-raised px-3 py-2.5 placeholder:text-muted/60 focus:outline-none ${error ? 'border-danger' : 'border-line focus:border-accent'}`}
        {...rest}
      />
      {hint && (
        <span id={hintId} className="mt-1 block text-xs text-muted">
          {hint}
        </span>
      )}
      {error && <span className="mt-1 block text-sm text-danger">{error}</span>}
    </label>
  );
}
