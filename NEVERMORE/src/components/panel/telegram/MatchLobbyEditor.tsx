import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { formatDateTime } from '@/lib/helpers.format';
import { clearLobbyAction, saveLobbyAction } from '@/features/lobby/lobby.actions';
import type { MatchLobby } from '@/features/lobby/lobby.service';

/** ID и пароль лобби для одного матча (6.4). Пароль видят только те, у кого есть право lobby.edit. */
export function MatchLobbyEditor({ tournamentId, groupId, matchId, lobby, hasBinding }: { tournamentId: string; groupId: string; matchId: string; lobby: MatchLobby | undefined; hasBinding: boolean }) {
  return (
    <details className="rounded-2xl border border-line bg-bg/30 p-3">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
        <span>ID и пароль лобби</span>
        {lobby ? (
          lobby.publishedAt ? (
            <UiBadge tone="ok">В чате · {formatDateTime(lobby.publishedAt)}</UiBadge>
          ) : (
            <UiBadge tone="warn">Сохранено, не отправлено</UiBadge>
          )
        ) : (
          <UiBadge tone="muted">Не задано</UiBadge>
        )}
      </summary>
      <div className="space-y-4 pt-3">
        <UiActionForm action={saveLobbyAction} submitLabel="Сохранить" fieldLabels={{ roomId: 'ID', password: 'Пароль', autoDeleteMinutes: 'Автоудаление' }}>
          <input type="hidden" name="tournamentId" value={tournamentId} />
          <input type="hidden" name="groupId" value={groupId} />
          <input type="hidden" name="matchId" value={matchId} />
          <div className="grid gap-3 md:grid-cols-3">
            <UiInput id={`room-${matchId}`} label="ID комнаты" name="roomId" required maxLength={32} autoComplete="off" spellCheck={false} defaultValue={lobby?.roomId ?? ''} />
            <UiInput id={`pass-${matchId}`} label="Пароль" name="password" maxLength={32} autoComplete="off" spellCheck={false} defaultValue={lobby?.password ?? ''} hint="Не пишется в журнал и логи" />
            <UiInput
              id={`autodel-${matchId}`}
              label="Удалить из чата через, мин"
              name="autoDeleteMinutes"
              type="number"
              min={1}
              max={240}
              inputMode="numeric"
              defaultValue={lobby?.autoDeleteMinutes ?? ''}
              hint="От старта матча; пусто — не удалять"
            />
          </div>
          <UiCheckbox id={`dm-${matchId}`} name="dmCaptains" label="Капитанам в личку" hint="За 15 минут до старта; кто не запускал бота — получит после «Старт»" />
          {hasBinding ? (
            <UiCheckbox id={`publish-${matchId}`} name="publish" label="Сразу отправить в тему лобби" hint="Самый высокий приоритет в очереди бота" defaultChecked />
          ) : (
            <p className="text-xs text-warn">Тема для ID не привязана: отправьте /id в нужной теме чата турнира и выберите группу. Сохранить можно и без неё.</p>
          )}
        </UiActionForm>
        {lobby && (
          <UiActionForm action={clearLobbyAction} submitLabel="Стереть ID и пароль" variant="danger" confirmLabel="Стереть и убрать из чата">
            <input type="hidden" name="tournamentId" value={tournamentId} />
            <input type="hidden" name="groupId" value={groupId} />
            <input type="hidden" name="matchId" value={matchId} />
          </UiActionForm>
        )}
      </div>
    </details>
  );
}
