import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { formatDateTime } from '@/lib/helpers.format';
import { deleteTeamlistAction, publishTeamlistAction, setTeamlistAutoupdateAction } from '@/features/telegram/telegram.actions';
import type { TeamlistState } from '@/features/telegram/telegram-bindings.service';

/** Список команд группы в Telegram (5B): где опубликован, обновить, удалить, автообновление. */
export function GroupTelegramCard({ tournamentId, groupId, state, canPublish, botUsername }: { tournamentId: string; groupId: string; state: TeamlistState; canPublish: boolean; botUsername: string }) {
  const published = state.bindings.filter((b) => b.publishedMessageId !== null);
  const hidden = (
    <>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="groupId" value={groupId} />
    </>
  );
  return (
    <UiCard as="section" className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Список команд в Telegram</h2>
        {state.bindings.length === 0 ? (
          <UiBadge tone="muted">Тема не привязана</UiBadge>
        ) : published.length > 0 ? (
          <UiBadge tone="ok" dot>
            Опубликован{published.length > 1 ? ` · ${published.length} чата` : ''}
          </UiBadge>
        ) : (
          <UiBadge tone="warn">Ещё не опубликован</UiBadge>
        )}
      </div>
      {state.bindings.length === 0 ? (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Добавьте @{botUsername} в чат турнира администратором (право удалять сообщения).</li>
          <li>В нужной теме отправьте <code className="text-hi">/teamlist</code> и выберите турнир и эту группу.</li>
          <li>Дальше список обновляется здесь кнопкой или сам — после каждой правки слотов.</li>
        </ol>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {state.bindings.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{b.chatTitle ?? 'Чат'}</span>
              {b.threadId && <span className="text-xs text-muted">тема #{b.threadId}</span>}
              {!b.isActive && <UiBadge tone="danger">Бот потерял доступ</UiBadge>}
              <span className="ml-auto text-xs text-muted">{b.publishedAt ? `обновлён ${formatDateTime(b.publishedAt)}` : 'не опубликован'}</span>
            </li>
          ))}
        </ul>
      )}
      {canPublish && state.bindings.length > 0 && (
        <div className="flex flex-wrap items-start gap-3 border-t border-line pt-4">
          <UiActionForm action={publishTeamlistAction} submitLabel={published.length ? 'Обновить сейчас' : 'Опубликовать'} className="space-y-2">
            {hidden}
          </UiActionForm>
          {published.length > 0 && (
            <UiActionForm action={deleteTeamlistAction} submitLabel="Удалить из чата" variant="danger" confirmLabel="Удалить сообщение" className="space-y-2">
              {hidden}
            </UiActionForm>
          )}
          <UiActionForm action={setTeamlistAutoupdateAction} submitLabel="Сохранить" variant="ghost" className="ml-auto flex flex-wrap items-center gap-3">
            {hidden}
            <UiCheckbox
              id={`autoupdate-${groupId}`}
              name="autoupdate"
              label="Автообновление"
              hint="Бот правит то же сообщение после изменений слотов (склейка до 15 с)"
              defaultChecked={state.autoupdate}
            />
          </UiActionForm>
        </div>
      )}
    </UiCard>
  );
}
