import type { Metadata } from 'next';
import { UiCard } from '@/components/ui/UiCard';
import { StateEmpty } from '@/components/states/StateEmpty';
import { AdventGrid } from '@/components/advent/AdventGrid';
import { AdventNotifyToggle } from '@/components/advent/AdventNotifyToggle';
import { TgLoginButton } from '@/components/advent/TgLoginButton';
import { ViewerLogoutButton } from '@/components/advent/ViewerLogoutButton';
import { getViewer } from '@/features/viewer/viewer-auth.service';
import { getAdventState, getPublicDraw } from '@/features/advent/advent.service';
import { getServerEnv } from '@/config/env.config';
import { formatShortDate, pluralRu } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Новогодний адвент' };

export default async function AdventPage() {
  const viewer = await getViewer();
  const state = await getAdventState(viewer);
  if (!state) {
    return <StateEmpty title="Адвент сейчас не проводится" hint="Следите за анонсами: календарь появится здесь и в боте." />;
  }
  const draw = await getPublicDraw(state.seasonId, viewer);
  const bot = getServerEnv().TELEGRAM_BOT_USERNAME;
  const running = state.today >= 1 && state.today <= state.daysCount;
  const todayCell = state.days.find((d) => d.day === state.today);
  const promos = state.days.filter((d) => d.promoCode);

  return (
    <div className="space-y-8">
      <section className="grid gap-6 md:grid-cols-[1fr_18rem] md:items-end">
        <div className="space-y-3">
          <h1 className="text-4xl font-black leading-none tracking-tight md:text-6xl">{state.title}</h1>
          <p className="max-w-xl text-muted">
            {state.daysCount} {pluralRu(state.daysCount, ['ящик', 'ящика', 'ящиков'])} с {formatShortDate(`${state.startsOn}T00:00:00+03:00`)}. Каждый день в 00:00 по Москве открывается новый: очки, значки, промокоды и
            билеты на розыгрыш {state.year}. Ящики с дымом — особые: их открывают те, кто недавно сыграл матч в турнире.
          </p>
          <p className="text-sm text-muted">
            Открывать можно здесь или в боте{' '}
            <a href={`https://t.me/${bot}?start=advent`} className="text-accent-text underline" target="_blank" rel="noopener noreferrer">
              @{bot}
            </a>{' '}
            — прогресс общий.
          </p>
        </div>
        <UiCard className="space-y-2">
          {running ? (
            <>
              <div className="text-sm text-muted">Сегодня</div>
              <div className="text-5xl font-black tabular-nums">
                {state.today}
                <span className="text-lg font-semibold text-muted"> / {state.daysCount}</span>
              </div>
              <div className="text-sm">{todayCell?.opened ? 'Сегодняшний ящик уже открыт' : 'Сегодняшний ящик ждёт'}</div>
            </>
          ) : state.today < 1 ? (
            <>
              <div className="text-sm text-muted">До старта</div>
              <div className="text-5xl font-black tabular-nums">
                {1 - state.today} <span className="text-lg font-semibold text-muted">{pluralRu(1 - state.today, ['день', 'дня', 'дней'])}</span>
              </div>
            </>
          ) : (
            <div className="text-lg font-bold">Адвент завершён</div>
          )}
        </UiCard>
      </section>

      {viewer ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span>
            Вы вошли как <b>{viewer.name ?? 'игрок'}</b>
            {viewer.username ? <span className="text-muted"> @{viewer.username}</span> : null}
          </span>
          <ViewerLogoutButton />
        </div>
      ) : (
        <UiCard className="space-y-3 border-accent/40">
          <h2 className="text-lg font-bold">Войдите через Telegram</h2>
          <p className="text-sm text-muted">Один человек — один ящик в день. Чтобы засчитать открытие, бот подтвердит, что это вы. Пароль не нужен.</p>
          <TgLoginButton />
        </UiCard>
      )}

      {state.requiredChats.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Условие участия — подписка:</span>
          {state.requiredChats.map((c) => (
            <a key={c.chat_id} href={c.url} target="_blank" rel="noopener noreferrer" className="rounded-full border border-line px-3 py-1.5 font-semibold hover:border-accent">
              {c.title}
            </a>
          ))}
        </div>
      )}

      <AdventGrid days={state.days} today={state.today} catchUpDays={state.catchUpDays} canOpen={viewer !== null && running} />
      {state.catchUpDays > 0 && running && (
        <p className="text-xs text-muted">
          Пропущенный день можно открыть ещё {state.catchUpDays} {pluralRu(state.catchUpDays, ['день', 'дня', 'дней'])}.
        </p>
      )}

      {viewer && (
        <section className="grid gap-4 md:grid-cols-3">
          <UiCard className="space-y-1">
            <div className="text-sm text-muted">Открыто</div>
            <div className="text-3xl font-black tabular-nums">{state.totals.opened}</div>
          </UiCard>
          <UiCard className="space-y-1">
            <div className="text-sm text-muted">Очки</div>
            <div className="text-3xl font-black tabular-nums">{state.totals.points}</div>
          </UiCard>
          <UiCard className="space-y-1">
            <div className="text-sm text-muted">Билеты на розыгрыш</div>
            <div className="text-3xl font-black tabular-nums">🎟 {state.totals.tickets}</div>
          </UiCard>
          {state.badges.length > 0 && (
            <UiCard className="space-y-2 md:col-span-3">
              <h2 className="font-bold">Значки</h2>
              <ul className="flex flex-wrap gap-2">
                {state.badges.map((b) => (
                  <li key={b.title} className="rounded-full bg-raised px-3 py-1.5 text-sm font-semibold">
                    {b.emoji} {b.title}
                  </li>
                ))}
              </ul>
            </UiCard>
          )}
          {promos.length > 0 && (
            <UiCard className="space-y-2 md:col-span-3">
              <h2 className="font-bold">Мои промокоды</h2>
              <ul className="space-y-1 text-sm">
                {promos.map((d) => (
                  <li key={d.day} className="flex flex-wrap gap-3">
                    <span className="text-muted">День {d.day}</span>
                    <code className="font-bold text-hi">{d.promoCode}</code>
                  </li>
                ))}
              </ul>
            </UiCard>
          )}
          <div className="md:col-span-3">
            <AdventNotifyToggle initial={state.notify} />
          </div>
        </section>
      )}

      <UiCard as="section" className="space-y-3">
        <h2 className="text-lg font-bold">Розыгрыш в последний день</h2>
        {draw.seedHash ? (
          <>
            <p className="text-sm text-muted">
              Победители выбираются по билетам: чем больше билетов, тем выше шанс, один человек — один приз. Случайное число зафиксировано заранее — вот его отпечаток (SHA-256).
              После розыгрыша мы опубликуем само число, и любой сможет пересчитать результат.
            </p>
            <code className="block break-all rounded-2xl bg-bg/60 p-3 text-xs text-hi">{draw.seedHash}</code>
          </>
        ) : (
          <p className="text-sm text-muted">Отпечаток случайного числа для розыгрыша появится здесь до старта.</p>
        )}
        {draw.drawnAt && (
          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-sm">
              Участников: {draw.participantsCount}, билетов: {draw.totalTickets}. Случайное число: <code className="break-all text-xs text-hi">{draw.seed}</code>
            </p>
            <ol className="space-y-1">
              {draw.winners.map((w) => (
                <li key={w.code} className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3 text-sm ${w.code === draw.myCode ? 'border-accent bg-accent/10' : 'border-line'}`}>
                  <span className="font-black">{w.place} место</span>
                  <code className="text-hi">{w.code}</code>
                  <span className="text-muted">🎟 {w.tickets}</span>
                  {w.code === draw.myCode && <span className="font-bold text-accent-text">Это вы!</span>}
                </li>
              ))}
            </ol>
            {draw.myCode && <p className="text-xs text-muted">Ваш код участника: {draw.myCode}</p>}
          </div>
        )}
      </UiCard>
    </div>
  );
}
