import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { removeDiscordAction, saveDiscordAction, testDiscordAction } from '@/features/discord/discord.actions';
import type { DiscordSettings } from '@/features/discord/discord.service';

/** Discord-канал турнира: итоги игр (как автопост в Telegram) и новости турнира. */
export function DiscordCard({ tournamentId, settings, canManage }: { tournamentId: string; settings: DiscordSettings; canManage: boolean }) {
  return (
    <UiCard as="section" className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Discord</h2>
        <UiBadge tone={!settings.connected ? 'muted' : settings.lastError ? 'danger' : settings.enabled ? 'ok' : 'muted'}>
          {!settings.connected ? 'Не подключён' : settings.lastError ? 'Ошибка' : settings.enabled ? 'Подключён' : 'Выключен'}
        </UiBadge>
      </div>
      <p className="text-sm text-muted">
        Итоги игр приходят тем же текстом, что и в Telegram (при включённом автопосте и опубликованной игре), новости турнира — при публикации. Адрес вебхука хранится только на сервере.
      </p>
      {settings.lastError && <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{settings.lastError}</p>}
      {canManage ? (
        <div className="space-y-3">
          <UiActionForm action={saveDiscordAction} submitLabel="Сохранить" fieldLabels={{ webhookUrl: 'Вебхук' }}>
            <input type="hidden" name="tournamentId" value={tournamentId} />
            <UiInput
              label="Адрес вебхука"
              name="webhookUrl"
              type="url"
              autoComplete="off"
              spellCheck={false}
              placeholder={settings.masked ?? 'https://discord.com/api/webhooks/…'}
              hint={settings.connected ? `Сейчас: ${settings.masked}. Оставьте пустым, чтобы не менять` : 'Discord → настройки канала → Интеграции → Вебхуки → «Копировать URL вебхука»'}
            />
            <div className="grid gap-1 sm:grid-cols-3">
              <UiCheckbox name="enabled" label="Включено" defaultChecked={settings.connected ? settings.enabled : true} />
              <UiCheckbox name="results" label="Итоги игр" defaultChecked={settings.results} />
              <UiCheckbox name="news" label="Новости" defaultChecked={settings.news} />
            </div>
          </UiActionForm>
          {settings.connected && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <UiActionForm action={testDiscordAction} submitLabel="Проверить" variant="ghost" pendingText="Отправляем…" className="flex">
                <input type="hidden" name="tournamentId" value={tournamentId} />
              </UiActionForm>
              <UiActionForm action={removeDiscordAction} submitLabel="Отключить" variant="subtle" confirmLabel="Отключить Discord" className="flex">
                <input type="hidden" name="tournamentId" value={tournamentId} />
              </UiActionForm>
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted">Настраивает организатор с правом «Публикации в Telegram».</p>
      )}
    </UiCard>
  );
}
