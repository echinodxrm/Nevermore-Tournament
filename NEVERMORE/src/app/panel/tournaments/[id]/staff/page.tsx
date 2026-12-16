import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { loadOr404, requirePageUser } from '@/features/auth/auth.guards';
import { listStaff } from '@/features/staff/staff.service';
import { addStaffAction, removeStaffAction, updateStaffAction } from '@/features/staff/staff.actions';
import { ASSISTANT_GRANTABLE, ASSISTANT_PERMISSION_LABELS, type AssistantPermission } from '@/features/roles/permissions.policy';

export const dynamic = 'force-dynamic';

const ROLE_OPTIONS = [
  { value: 'judge', label: 'Судья — результаты, пруфы, жалобы, замены' },
  { value: 'manager', label: 'Менеджер — регистрация, слоты, пруфы, ID, тимлист, рассылки (без результатов)' },
  { value: 'assistant', label: 'Помощник — только отмеченные права' },
];

function PermissionBoxes({ idPrefix, checked }: { idPrefix: string; checked: readonly AssistantPermission[] }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">Права помощника</legend>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {ASSISTANT_GRANTABLE.map((p) => (
          <UiCheckbox key={p} id={`${idPrefix}-${p}`} name={`perm_${p}`} label={ASSISTANT_PERMISSION_LABELS[p]} defaultChecked={checked.includes(p)} />
        ))}
      </div>
      <p className="text-xs text-muted">Для судьи права фиксированы; галочки учитываются только у помощника.</p>
    </fieldset>
  );
}

export default async function StaffPage({ params }: { params: { id: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/staff`);
  const staff = await loadOr404(() => listStaff(user, params.id));

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">
        Судьи и помощники видят только этот турнир. Аккаунты для них создаёт владелец платформы; здесь вы выдаёте доступ по логину. Контакты капитанов судьям и помощникам не показываются.
      </p>
      {staff.length === 0 ? (
        <StateEmpty title="Команда турнира пуста" hint="Добавьте судью или помощника по логину аккаунта формой ниже." />
      ) : (
        <ul className="space-y-3">
          {staff.map((m) => (
            <li key={m.id}>
              <UiCard className="space-y-3 p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{m.displayName ?? m.username}</span>
                  <span className="text-sm text-muted">@{m.username}</span>
                  <UiBadge tone={m.role === 'judge' ? 'accent' : m.role === 'manager' ? 'ok' : 'hi'}>{m.role === 'judge' ? 'Судья' : m.role === 'manager' ? 'Менеджер' : 'Помощник'}</UiBadge>
                  {!m.isActive && <UiBadge tone="danger">Аккаунт отключён</UiBadge>}
                </div>
                {m.role === 'assistant' && (
                  <p className="text-sm text-muted">
                    {m.permissions.length === 0 ? 'Прав нет — только просмотр.' : m.permissions.map((p) => ASSISTANT_PERMISSION_LABELS[p]).join(' · ')}
                  </p>
                )}
                <details className="rounded-2xl border border-line bg-bg/30 p-4">
                  <summary className="cursor-pointer text-sm font-semibold">Изменить права</summary>
                  <div className="space-y-4 pt-4">
                    <UiActionForm action={updateStaffAction} submitLabel="Сохранить права">
                      <input type="hidden" name="tournamentId" value={params.id} />
                      <input type="hidden" name="staffId" value={m.id} />
                      <UiSelect id={`role-${m.id}`} label="Роль в турнире" name="role" defaultValue={m.role} options={ROLE_OPTIONS} />
                      <PermissionBoxes idPrefix={`perm-${m.id}`} checked={m.permissions} />
                    </UiActionForm>
                    <UiActionForm action={removeStaffAction} submitLabel="Отозвать доступ" variant="danger" confirmLabel="Отозвать">
                      <input type="hidden" name="tournamentId" value={params.id} />
                      <input type="hidden" name="staffId" value={m.id} />
                    </UiActionForm>
                  </div>
                </details>
              </UiCard>
            </li>
          ))}
        </ul>
      )}
      <UiCard as="section" className="space-y-4 p-6">
        <h2 className="text-lg font-bold">Добавить в команду турнира</h2>
        <UiActionForm action={addStaffAction} submitLabel="Выдать доступ" resetOnSuccess fieldLabels={{ username: 'Логин', role: 'Роль' }}>
          <input type="hidden" name="tournamentId" value={params.id} />
          <div className="grid gap-4 md:grid-cols-2">
            <UiInput label="Логин аккаунта" name="username" required maxLength={32} autoComplete="off" placeholder="judge_ivan" />
            <UiSelect label="Роль в турнире" name="role" defaultValue="judge" options={ROLE_OPTIONS} />
          </div>
          <PermissionBoxes idPrefix="perm-new" checked={['results.edit']} />
        </UiActionForm>
      </UiCard>
    </div>
  );
}
