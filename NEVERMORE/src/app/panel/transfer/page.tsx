import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { TransferWizard } from '@/components/panel/transfer/TransferWizard';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { claudeAvailable } from '@/lib/claude.client.server';

export const dynamic = 'force-dynamic';

export default async function TransferPage() {
  await requirePagePermission('tournament.create', '/panel/transfer');
  return (
    <div className="space-y-6">
      <UiPageHeader
        eyebrow="Турниры"
        title="Перенос турнира"
        hint="Переносите турниры, которые проводите вы (или организатор, который переходит к вам): анонс → план → черновик со стадиями, группами и временем."
      />
      <TransferWizard aiReady={claudeAvailable()} />
    </div>
  );
}
