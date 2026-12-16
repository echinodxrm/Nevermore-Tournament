import { UiCard } from '@/components/ui/UiCard';
import { UiCopyButton } from '@/components/ui/UiCopyButton';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { reissueTicketAction } from '@/features/tickets/ticket.actions';
import type { PanelTicket } from '@/features/tickets/ticket.service';

/** Билеты слотов: ссылка для капитана (её же бот присылает после регистрации) и перевыпуск. */
export function GroupTicketsCard({ tournamentId, groupId, baseUrl, tickets }: { tournamentId: string; groupId: string; baseUrl: string; tickets: PanelTicket[] }) {
  if (tickets.length === 0) return null;
  return (
    <UiCard as="section" className="space-y-3 p-5">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">
            <span className="mr-1.5 inline-block text-muted transition-transform group-open:rotate-90">›</span>Билеты команд
          </h2>
          <span className="text-sm text-muted">{tickets.length} ссылок</span>
        </summary>
        <p className="mt-3 text-sm text-muted">
          Страница со слотом, временем и составом без контактов. Открывается, пока турнир опубликован. Если ссылка ушла не туда — перевыпустите: старая перестанет работать.
        </p>
        <ul className="mt-3 divide-y divide-line/60 rounded-2xl border border-line">
          {tickets.map((t) => (
            <li key={t.slotNumber} className="flex flex-wrap items-center gap-2 p-3 text-sm">
              <span className="w-8 font-display text-xl font-black text-accent-text tabular-nums">{t.slotNumber}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{t.teamName}</span>
              <UiCopyButton value={`${baseUrl}/ticket/${t.token}`} label="Ссылка" />
              <UiActionForm action={reissueTicketAction} submitLabel="Перевыпустить" variant="subtle" confirmLabel="Перевыпустить" className="flex">
                <input type="hidden" name="tournamentId" value={tournamentId} />
                <input type="hidden" name="groupId" value={groupId} />
                <input type="hidden" name="slotNumber" value={t.slotNumber} />
              </UiActionForm>
            </li>
          ))}
        </ul>
      </details>
    </UiCard>
  );
}
