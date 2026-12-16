import Link from 'next/link';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { uiButtonClass } from '@/components/ui/UiButton';
import { TournamentTabs } from '@/components/panel/TournamentTabs';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { getPanelTournament } from '@/features/tournaments/tournaments.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { canInTournament } from '@/features/roles/permissions.policy';
import { tournamentStatusLabel } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

/** Общая шапка разделов турнира. Доступ проверяется здесь и повторно в каждой странице и действии (SEC-4). */
export default async function TournamentLayout({ children, params }: { children: React.ReactNode; params: { id: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}`);
  const { access, tournament } = await loadOr404(async () => ({
    access: await requireTournamentAccess(user, params.id, 'tournament.view'),
    tournament: await getPanelTournament(user, params.id),
  }));
  const published = tournament.publishStatus === 'published';
  return (
    <div className="space-y-6">
      <Link href="/panel/tournaments" className="text-sm text-muted hover:text-white">
        ← Все турниры
      </Link>
      <UiPageHeader
        eyebrow="Турнир"
        title={tournament.title}
        hint={`Адрес на сайте: /events/${tournament.slug}`}
        actions={
          <>
            <UiBadge tone={tournament.status === 'live' ? 'accent' : 'muted'}>{tournamentStatusLabel[tournament.status]}</UiBadge>
            {published ? (
              <Link href={`/events/${tournament.slug}`} className={uiButtonClass('ghost')}>
                Открыть на сайте
              </Link>
            ) : (
              <UiBadge tone="muted">Черновик</UiBadge>
            )}
          </>
        }
      />
      <TournamentTabs
        tournamentId={tournament.id}
        showStaff={canInTournament(toActor(user), 'staff.manage', access.context)}
        showPayments={canInTournament(toActor(user), 'payments.manage', access.context)}
      />
      {children}
    </div>
  );
}
