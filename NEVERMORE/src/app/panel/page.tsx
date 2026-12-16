import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { uiButtonClass } from '@/components/ui/UiButton';
import { requirePageUser, toActor } from '@/features/auth/auth.guards';
import { listPanelTournaments } from '@/features/tournaments/tournaments.service';
import { getTelegramLinkState } from '@/features/telegram-link/telegram-link.service';
import { can, ROLE_LABELS } from '@/features/roles/permissions.policy';
import { describeSubscription, getSubscriptionState } from '@/features/billing/subscription.policy';
import { getPanelDashboard, type DashboardGroup } from '@/features/dashboard/panel-dashboard.service';
import { GroupStatusBadge } from '@/components/public/StatusBadges';
import { SlotGauge } from '@/components/public/SlotGauge';
import { formatShortDate, formatTime, pluralRu } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

function Step({ n, done, title, hint, href, cta }: { n: number; done: boolean; title: string; hint: string; href: string; cta: string }) {
  return (
    <li className="flex items-start gap-3 p-4">
      <span
        aria-hidden
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-display text-sm font-black ${done ? 'bg-ok/15 text-ok' : 'border border-white/15 text-white/70'}`}
      >
        {done ? '✓' : n}
      </span>
      <div className="min-w-0 flex-1">
        <div className={`font-semibold ${done ? 'text-muted line-through' : ''}`}>{title}</div>
        <div className="text-sm text-muted">{hint}</div>
      </div>
      {!done && (
        <Link href={href} className={uiButtonClass('ghost', 'shrink-0 text-xs')}>
          {cta}
        </Link>
      )}
    </li>
  );
}

function SoonGroup({ g }: { g: DashboardGroup }) {
  const base = `/panel/tournaments/${g.tournamentId}/groups/${g.id}`;
  const started = g.startsAt !== null && new Date(g.startsAt).getTime() <= Date.now();
  return (
    <li className="grid gap-3 p-4 sm:grid-cols-[5.5rem_1fr_auto] sm:items-center">
      <div className="flex items-baseline gap-2 sm:block">
        <div className={`font-display text-3xl font-black leading-none tabular-nums ${started ? 'text-accent-text' : ''}`}>{g.startsAt ? formatTime(g.startsAt) : '—'}</div>
        <div className="text-xs text-muted">{g.startsAt ? formatShortDate(g.startsAt) : ''}</div>
      </div>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">
            {g.stageName} {g.name}
          </span>
          <GroupStatusBadge status={g.status} />
        </div>
        <div className="truncate text-xs text-muted">{g.tournamentTitle}</div>
        <SlotGauge filled={g.filled} capacity={g.capacity} label={`${g.filled}/${g.capacity} в слотах, подтвердили ${g.confirmed}`} />
      </div>
      <div className="flex gap-2">
        <Link href={base} className={uiButtonClass('ghost', 'text-xs')}>
          Слоты
        </Link>
        <Link href={`${base}/results`} className={uiButtonClass(started ? 'primary' : 'subtle', 'text-xs')}>
          Результаты
        </Link>
      </div>
    </li>
  );
}

export default async function PanelHomePage({ searchParams }: { searchParams: { denied?: string } }) {
  const user = await requirePageUser('/panel');
  const [tournaments, telegram, dashboard] = await Promise.all([listPanelTournaments(user), getTelegramLinkState(user), getPanelDashboard(user)]);
  const published = tournaments.filter((t) => t.publishStatus === 'published').length;
  const live = tournaments.filter((t) => t.status === 'live').length;
  const subscription = getSubscriptionState({ role: user.role, isActive: user.isActive, subscriptionExpiresAt: user.subscriptionExpiresAt });
  const canCreate = can(toActor(user), 'tournament.create');
  const setupDone = telegram.linked && (!canCreate || (tournaments.some((t) => t.stagesCount > 0) && published > 0));

  return (
    <div className="space-y-6">
      {searchParams.denied && (
        <p role="alert" className="rounded-card border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
          Этот раздел недоступен для вашей роли.
        </p>
      )}
      <UiPageHeader
        eyebrow={ROLE_LABELS[user.role]}
        title={`Привет, ${user.displayName ?? user.username}`}
        hint={describeSubscription(subscription)}
        actions={
          canCreate ? (
            <Link href="/panel/tournaments#create" className={uiButtonClass('primary')}>
              Новый турнир
            </Link>
          ) : undefined
        }
      />
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Турниров', value: tournaments.length, tone: '' },
          { label: 'Опубликовано', value: published, tone: '' },
          { label: 'Идут сейчас', value: live, tone: live > 0 ? 'text-accent-text' : '' },
        ].map((s) => (
          <UiCard key={s.label} className="space-y-1 p-4 md:p-5">
            <div className={`nm-count font-display text-display-md font-black leading-none ${s.tone}`} style={{ ['--nm-num' as string]: s.value }} aria-hidden />
            <div className="text-sm text-muted">
              <span className="sr-only">{s.value} </span>
              {s.label}
            </div>
          </UiCard>
        ))}
      </div>
      {(dashboard.attention.length > 0 || dashboard.disputes.length > 0) && (
        <section className="space-y-3" aria-labelledby="attention-title">
          <h2 id="attention-title" className="nm-section-title">
            Требует внимания
          </h2>
          <ul className="space-y-2">
            {dashboard.disputes.map((d) => (
              <li key={`d-${d.tournamentId}`}>
                <Link
                  href={`/panel/tournaments/${d.tournamentId}/disputes`}
                  className="flex flex-wrap items-center gap-2 rounded-card border border-danger/35 bg-gradient-to-r from-danger/[0.08] to-transparent p-4 text-sm transition hover:border-danger/70"
                >
                  <span aria-hidden className="h-2 w-2 animate-pulse-dot rounded-full bg-danger" />
                  <span className="font-semibold">{d.tournamentTitle}</span>
                  <span className="text-danger">
                    {d.count} {pluralRu(d.count, ['открытая жалоба', 'открытые жалобы', 'открытых жалоб'])} на результаты
                  </span>
                  <span className="ml-auto text-xs font-semibold text-white/80">Разобрать</span>
                </Link>
              </li>
            ))}
            {dashboard.attention.map((a) => (
              <li key={a.groupId}>
                <Link
                  href={`/panel/tournaments/${a.tournamentId}/groups/${a.groupId}/results`}
                  className="flex flex-wrap items-center gap-2 rounded-card border border-warn/35 bg-gradient-to-r from-warn/[0.08] to-transparent p-4 text-sm transition hover:border-warn/70"
                >
                  <span aria-hidden className="h-2 w-2 animate-pulse-dot rounded-full bg-warn" />
                  <span className="font-semibold">
                    {a.tournamentTitle}, группа {a.groupName}
                  </span>
                  <span className="text-warn">
                    {a.count} {pluralRu(a.count, ['игра', 'игры', 'игр'])} с неопубликованными результатами
                  </span>
                  <span className="ml-auto text-xs font-semibold text-white/80">Опубликовать</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3" aria-labelledby="soon-title">
        <div className="flex items-end justify-between gap-2">
          <h2 id="soon-title" className="nm-section-title">
            Ближайшие 36 часов
          </h2>
          <Link href="/panel/schedule" className="text-sm text-muted underline-offset-4 transition-colors hover:text-white hover:underline">
            Расписание
          </Link>
        </div>
        {dashboard.soon.length === 0 ? (
          <UiCard className="text-sm text-muted">Групп со стартом в ближайшие 36 часов нет. Время групп задаётся в разделе «Стадии и группы» турнира.</UiCard>
        ) : (
          <UiCard className="p-0">
            <ul className="divide-y divide-line/60">
              {dashboard.soon.map((g) => (
                <SoonGroup key={g.id} g={g} />
              ))}
            </ul>
          </UiCard>
        )}
      </section>
      {!setupDone && (
      <section className="space-y-3">
        <h2 className="nm-section-title">С чего начать</h2>
        <UiCard className="p-0">
          <ol className="divide-y divide-line/60">
            <Step
              n={1}
              done={telegram.linked}
              title="Привязать Telegram"
              hint="Команды бота (/teamlist, /id, /proof) работают только у привязанных организаторов."
              href="/panel/profile#telegram"
              cta="Привязать"
            />
            {canCreate && (
              <Step n={2} done={tournaments.length > 0} title="Создать турнир" hint="Турнир создаётся черновиком и не виден зрителям." href="/panel/tournaments#create" cta="Создать" />
            )}
            {canCreate && (
              <Step
                n={3}
                done={tournaments.some((t) => t.stagesCount > 0)}
                title="Добавить стадии и группы"
                hint="Стадия, группы со временем старта и команды в слотах — основа расписания и таблиц."
                href={tournaments[0] ? `/panel/tournaments/${tournaments[0].id}/stages` : '/panel/tournaments'}
                cta="Открыть"
              />
            )}
            {canCreate && (
              <Step
                n={4}
                done={published > 0}
                title="Опубликовать турнир"
                hint="После публикации появится публичная страница турнира."
                href={tournaments[0] ? `/panel/tournaments/${tournaments[0].id}` : '/panel/tournaments'}
                cta="Открыть"
              />
            )}
          </ol>
        </UiCard>
      </section>
      )}
      {tournaments.length > 0 && (
        <section className="space-y-3">
          <h2 className="nm-section-title">Последние турниры</h2>
          {tournaments.slice(0, 3).map((t) => (
            <Link
              key={t.id}
              href={`/panel/tournaments/${t.id}`}
              className="nm-edge flex items-center justify-between gap-3 rounded-card p-4 transition duration-200 hover:-translate-y-px hover:shadow-lift"
            >
              <span className="truncate font-semibold">{t.title}</span>
              <UiBadge tone={t.publishStatus === 'published' ? 'ok' : 'muted'}>{t.publishStatus === 'published' ? 'Опубликован' : 'Черновик'}</UiBadge>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
