import { CoverArt } from '@/components/panel/arena/CoverArt';
import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { PanelTournamentsSubnav } from '@/components/layout/PanelTournamentsSubnav';
import { TournamentForm } from '@/components/panel/forms/TournamentForm';
import { requirePageUser, toActor } from '@/features/auth/auth.guards';
import { listPanelTournaments } from '@/features/tournaments/tournaments.service';
import { can } from '@/features/roles/permissions.policy';
import { isSubscriptionActive } from '@/features/billing/subscription.policy';
import { formatDateRange, tournamentStatusLabel } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function PanelTournamentsPage({ searchParams }: { searchParams: { deleted?: string } }) {
  const user = await requirePageUser('/panel/tournaments');
  const tournaments = await listPanelTournaments(user);
  const canCreate = can(toActor(user), 'tournament.create');
  const subscriptionOk = isSubscriptionActive({ role: user.role, isActive: user.isActive, subscriptionExpiresAt: user.subscriptionExpiresAt });

  return (
    <div className="space-y-6">
      <PanelTournamentsSubnav />
      <UiPageHeader title="Турниры" hint={user.role === 'owner' ? 'Все турниры платформы.' : 'Ваши турниры и турниры, куда вас назначили.'} />
      {searchParams.deleted && (
        <p role="status" className="rounded-card border border-ok/30 bg-ok/10 p-4 text-sm text-ok">
          Турнир удалён.
        </p>
      )}
      {tournaments.length === 0 ? (
        <StateEmpty
          title="Турниров пока нет"
          hint={canCreate ? 'Создайте первый турнир формой ниже: он появится черновиком.' : 'Организатор ещё не назначил вас ни в один турнир.'}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {tournaments.map((t, i) => (
            <li key={t.id} className="nm-row-in" style={{ ['--i' as string]: Math.min(i, 10) }}>
              <Link
                href={`/panel/tournaments/${t.id}`}
                className="nm-edge group block overflow-hidden rounded-[22px] shadow-card transition-transform duration-300 hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transform-none"
              >
                <CoverArt src={t.bannerUrl} shade="soft" className="h-28" />
                <div className="-mt-10 space-y-3 p-4">
                  <div className="flex items-end justify-between gap-3">
                    <span className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/15 bg-raised font-display text-2xl font-black shadow-lift">
                      {t.bannerUrl ? <img src={t.bannerUrl} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" /> : t.title.slice(0, 1)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${t.status === 'live' ? 'border-accent/50 bg-accent/15 text-white' : t.status === 'finished' ? 'border-line text-muted' : 'border-ok/40 bg-ok/10 text-ok'}`}
                    >
                      {t.status === 'live' && <span aria-hidden className="nm-live h-1.5 w-1.5 rounded-full bg-accent" />}
                      {tournamentStatusLabel[t.status]}
                    </span>
                  </div>
                  <div className="truncate text-lg font-bold">{t.title}</div>
                  <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <div className="flex gap-1.5">
                      <dt className="text-muted">Групп</dt>
                      <dd className="font-bold tabular-nums">{t.groupsCount ?? 0}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="text-muted">Команд</dt>
                      <dd className="font-bold tabular-nums">{t.teamsCount ?? 0}</dd>
                    </div>
                    <div className="text-muted">{formatDateRange(t.startsAt, t.endsAt)}</div>
                    {user.role === 'owner' && t.ownerUsername && <div className="text-muted">@{t.ownerUsername}</div>}
                  </dl>
                  <div className="flex items-center justify-between text-xs">
                    <span className={t.publishStatus === 'published' ? 'text-ok' : 'text-muted'}>{t.publishStatus === 'published' ? '● На сайте' : '○ Черновик'}</span>
                    <span className="text-muted transition-colors group-hover:text-white">Открыть</span>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {canCreate && (
        <UiCard as="section" className="space-y-4 p-6">
          <h2 id="create" className="scroll-mt-24 text-lg font-bold">
            Новый турнир
          </h2>
          {subscriptionOk ? (
            <TournamentForm />
          ) : (
            <p className="text-sm text-danger">Подписка истекла: создание турниров недоступно. Продлите подписку у владельца платформы.</p>
          )}
        </UiCard>
      )}
    </div>
  );
}
