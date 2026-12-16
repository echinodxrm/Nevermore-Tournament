import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { StateEmpty } from '@/components/states/StateEmpty';
import { DisputeItem } from '@/components/panel/disputes/DisputeItem';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { canInTournament } from '@/features/roles/permissions.policy';
import { listTournamentDisputes } from '@/features/disputes/disputes.service';
import { DISPUTE_SLA_MINUTES, DISPUTE_WINDOW_MINUTES } from '@/features/disputes/disputes.helpers';

export const dynamic = 'force-dynamic';

export default async function TournamentDisputesPage({ params }: { params: { id: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/disputes`);
  const { access, disputes } = await loadOr404(async () => ({
    access: await requireTournamentAccess(user, params.id, 'tournament.view'),
    disputes: await listTournamentDisputes(user, params.id),
  }));
  const canReview = canInTournament(toActor(user), 'disputes.review', access.context);
  const open = disputes.filter((d) => d.status === 'open');
  const done = disputes.filter((d) => d.status !== 'open');
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <UiCard as="section" className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Очередь жалоб</h2>
            <UiBadge tone={open.length ? 'warn' : 'muted'}>{open.length}</UiBadge>
          </div>
          {open.length === 0 ? (
            <StateEmpty title="Открытых жалоб нет" hint="Капитаны подают жалобы из приложения в течение получаса после публикации результатов." />
          ) : (
            <ul className="divide-y divide-line/60 overflow-hidden rounded-2xl border border-line">
              {open.map((d) => (
                <DisputeItem key={d.id} tournamentId={params.id} dispute={d} canReview={canReview} />
              ))}
            </ul>
          )}
        </UiCard>
        {done.length > 0 && (
          <UiCard as="section" className="space-y-3 p-5">
            <h2 className="text-lg font-bold">Решённые</h2>
            <ul className="divide-y divide-line/60 overflow-hidden rounded-2xl border border-line">
              {done.map((d) => (
                <DisputeItem key={d.id} tournamentId={params.id} dispute={d} canReview={false} />
              ))}
            </ul>
          </UiCard>
        )}
      </div>
      <aside>
        <UiCard className="space-y-2 p-5 text-sm text-muted">
          <h2 className="font-bold text-white">Как это работает</h2>
          <p>Капитан оспаривает опубликованную игру в приложении (раздел «Мои матчи») в течение {DISPUTE_WINDOW_MINUTES} минут после публикации, со скриншотом.</p>
          <p>Организатору и судьям с привязанным Telegram бот присылает уведомление. Жалобы старше {DISPUTE_SLA_MINUTES} минут подсвечиваются красным.</p>
          <p>Пока жалоба открыта, итоги этой игры не уходят в автопост. Решение получает капитан, оно записывается в журнал и видно в истории игры.</p>
          <p>Принять жалобу — не значит изменить таблицу: исправьте результаты игры и опубликуйте их заново.</p>
        </UiCard>
      </aside>
    </div>
  );
}
