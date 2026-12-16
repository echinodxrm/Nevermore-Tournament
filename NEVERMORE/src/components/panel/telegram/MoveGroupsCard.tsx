import { UiCard } from '@/components/ui/UiCard';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { moveGroupsToThreadAction } from '@/features/telegram/telegram.actions';
import type { PanelBinding } from '@/features/telegram/telegram-bindings.service';

/** Массовая смена темы: несколько групп сразу получают «список команд» или «ID и пароль» в выбранной теме. */
export function MoveGroupsCard({ tournamentId, bindings, groups }: { tournamentId: string; bindings: PanelBinding[]; groups: Array<{ id: string; label: string }> }) {
  const threads = new Map<string, PanelBinding>();
  for (const b of bindings) if (b.isActive && !threads.has(b.threadKey)) threads.set(b.threadKey, b);
  if (threads.size === 0 || groups.length === 0) return null;
  return (
    <UiCard as="section" className="space-y-3 p-5">
      <details className="group">
        <summary className="cursor-pointer list-none text-lg font-bold">
          <span className="mr-1.5 inline-block text-muted transition-transform group-open:rotate-90">›</span>Перенести группы в другую тему
        </summary>
        <div className="space-y-4 pt-4">
          <p className="text-sm text-muted">Например, все группы второго дня — в новую тему чата. Тема должна уже быть привязана к турниру хотя бы одной командой бота.</p>
          <UiActionForm action={moveGroupsToThreadAction} submitLabel="Перенести" pendingText="Переносим…" fieldLabels={{ targetBindingId: 'Тема', purpose: 'Что' }}>
            <input type="hidden" name="tournamentId" value={tournamentId} />
            <div className="grid gap-4 sm:grid-cols-2">
              <UiSelect
                label="Куда"
                name="targetBindingId"
                options={[...threads.values()].map((b) => ({ value: b.id, label: `${b.chatTitle ?? 'Чат'}${b.threadId ? ` · тема #${b.threadId}` : ' · без темы'}` }))}
              />
              <UiSelect
                label="Что переносим"
                name="purpose"
                options={[
                  { value: 'teamlist', label: 'Список команд' },
                  { value: 'lobby', label: 'ID и пароль лобби' },
                ]}
              />
            </div>
            <fieldset className="grid gap-1 sm:grid-cols-2">
              <legend className="mb-1 text-sm font-medium">Группы</legend>
              {groups.map((g) => (
                <label key={g.id} className="flex min-h-9 items-center gap-3 text-sm">
                  <input type="checkbox" name="groupIds" value={g.id} className="h-4 w-4 accent-accent" />
                  {g.label}
                </label>
              ))}
            </fieldset>
          </UiActionForm>
        </div>
      </details>
    </UiCard>
  );
}
