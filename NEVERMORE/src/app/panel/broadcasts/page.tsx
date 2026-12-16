import { UiCard } from '@/components/ui/UiCard';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { BroadcastComposer } from '@/components/panel/broadcasts/BroadcastComposer';
import { BroadcastHistory } from '@/components/panel/broadcasts/BroadcastHistory';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listBroadcasts } from '@/features/broadcasts/broadcast.service';
import { BROADCAST_LIMITS } from '@/features/broadcasts/broadcast.helpers';

export const dynamic = 'force-dynamic';

export default async function PlatformBroadcastsPage() {
  const user = await requirePagePermission('broadcasts.platform', '/panel/broadcasts');
  const history = await listBroadcasts(user, null);
  return (
    <div className="space-y-6">
      <UiPageHeader
        title="Рассылки площадки"
        hint={`Сообщение всем, кто писал боту и не отключил рассылки. До ${BROADCAST_LIMITS.owner.perBroadcast} получателей за раз. Рассылки капитанам конкретного турнира — во вкладке турнира «Рассылки».`}
      />
      <UiCard as="section" className="space-y-4 p-5">
        <BroadcastComposer tournamentId={null} stages={[]} groups={[]} title="Nevermore" />
      </UiCard>
      <UiCard as="section" className="space-y-3 p-5">
        <h2 className="text-lg font-bold">Журнал</h2>
        <BroadcastHistory items={history} />
      </UiCard>
    </div>
  );
}
