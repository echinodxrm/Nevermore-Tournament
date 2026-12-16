'use client';

import { useState } from 'react';
import { useFormState } from 'react-dom';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiSubmitButton } from '@/components/ui/UiSubmitButton';
import { UiConfirmSubmit } from '@/components/ui/UiConfirmSubmit';
import { UiFormMessage } from '@/components/ui/UiFormMessage';
import { UiBadge } from '@/components/ui/UiBadge';
import {
  createAccountAction,
  resetPasswordAction,
  setAccountActiveAction,
  setOcrLimitAction,
  setSubscriptionAction,
} from '@/features/accounts/accounts.actions';
import { formatDateTime } from '@/lib/helpers.format';
import type { AccountListItem } from '@/features/accounts/accounts.service';
import type { AppRole } from '@/features/roles/permissions.policy';

const ROLE_LABEL: Record<AppRole, string> = { owner: 'Владелец', organizer: 'Организатор', judge: 'Судья', manager: 'Менеджер', assistant: 'Помощник' };

export function CreateAccountForm() {
  const [state, action] = useFormState(createAccountAction, null);
  const [role, setRole] = useState('organizer');
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <UiInput label="Логин" name="username" required autoCapitalize="none" spellCheck={false} hint="3–32 символа: a–z, 0–9, «_», «.», «-»" error={fe?.username} />
        <UiInput label="Имя в панели" name="displayName" maxLength={64} hint="Необязательно" error={fe?.displayName} />
        <UiInput label="Временный пароль" name="password" type="password" autoComplete="new-password" required minLength={10} hint="Не короче 10 символов. Попросите сменить после входа" error={fe?.password} />
        <UiSelect
          label="Роль"
          name="role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          options={[
            { value: 'organizer', label: 'Организатор' },
            { value: 'judge', label: 'Судья' },
            { value: 'manager', label: 'Менеджер' },
            { value: 'assistant', label: 'Помощник' },
          ]}
          error={fe?.role}
        />
        {role === 'organizer' && (
          <UiInput label="Подписка, дней" name="subscriptionDays" type="number" min={0} max={3650} defaultValue={30} hint="0 — без подписки (создание турниров заблокировано)" error={fe?.subscriptionDays} />
        )}
      </div>
      <UiFormMessage state={state} />
      <UiSubmitButton pendingText="Создаём…">Создать аккаунт</UiSubmitButton>
    </form>
  );
}

function ActiveToggle({ account }: { account: AccountListItem }) {
  const [state, action] = useFormState(setAccountActiveAction, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={account.id} />
      <input type="hidden" name="active" value={account.isActive ? 'false' : 'true'} />
      {account.isActive ? (
        <UiConfirmSubmit label="Отключить" confirmLabel="Отключить и разлогинить" />
      ) : (
        <UiSubmitButton variant="ghost">Включить</UiSubmitButton>
      )}
      <UiFormMessage state={state} />
    </form>
  );
}

function SubscriptionForm({ account }: { account: AccountListItem }) {
  const [state, action] = useFormState(setSubscriptionAction, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={account.id} />
      <input type="hidden" name="mode" value="extend" />
      <div className="flex flex-wrap items-end gap-2">
        <UiInput label="Продлить на дней" name="days" type="number" min={1} max={3650} defaultValue={30} className="w-40" />
        <UiSubmitButton variant="ghost">Продлить</UiSubmitButton>
      </div>
      <UiFormMessage state={state} />
    </form>
  );
}

function OcrLimitForm({ account }: { account: AccountListItem }) {
  const [state, action] = useFormState(setOcrLimitAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={account.id} />
      <div className="flex flex-wrap items-end gap-2">
        <UiInput
          label="Скриншотов в месяц"
          name="limit"
          type="number"
          min={0}
          max={100000}
          defaultValue={account.ocrMonthlyLimit}
          hint="Распознавание через Gemini; 0 — выключено"
          className="w-48"
          error={fe?.limit}
        />
        <UiSubmitButton variant="ghost">Сохранить</UiSubmitButton>
      </div>
      <UiFormMessage state={state} />
    </form>
  );
}

function ResetPasswordForm({ account }: { account: AccountListItem }) {
  const [state, action] = useFormState(resetPasswordAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={account.id} />
      <div className="flex flex-wrap items-end gap-2">
        <UiInput label="Новый временный пароль" name="password" type="password" autoComplete="new-password" minLength={10} required className="w-64" error={fe?.password} />
        <UiConfirmSubmit label="Сбросить пароль" confirmLabel="Сбросить" variant="ghost" />
      </div>
      <UiFormMessage state={state} />
    </form>
  );
}

export function AccountCard({ account, isSelf }: { account: AccountListItem; isSelf: boolean }) {
  const expired = account.role === 'organizer' && (!account.subscriptionExpiresAt || new Date(account.subscriptionExpiresAt).getTime() <= Date.now());
  return (
    <details className="group rounded-card border border-line bg-card shadow-card open:border-accent/40">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">
            {account.displayName ?? account.username} <span className="text-sm font-normal text-muted">@{account.username}</span>
          </div>
          <div className="text-xs text-muted">
            {account.lastLoginAt ? `Последний вход ${formatDateTime(account.lastLoginAt)}` : 'Ещё не входил'}
            {account.role === 'organizer' &&
              (account.subscriptionExpiresAt ? ` · подписка до ${formatDateTime(account.subscriptionExpiresAt)}` : ' · без подписки')}
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          <UiBadge tone={account.role === 'owner' ? 'accent' : 'muted'}>{ROLE_LABEL[account.role]}</UiBadge>
          {!account.isActive && <UiBadge tone="danger">Отключён</UiBadge>}
          {account.isActive && expired && <UiBadge tone="warn">Подписка истекла</UiBadge>}
          {account.telegramLinked && <UiBadge tone="ok">TG</UiBadge>}
        </div>
      </summary>
      {!isSelf && account.role !== 'owner' && (
        <div className="space-y-5 border-t border-line p-4">
          {account.role === 'organizer' && <SubscriptionForm account={account} />}
          {account.role === 'organizer' && <OcrLimitForm account={account} />}
          <ResetPasswordForm account={account} />
          <ActiveToggle account={account} />
        </div>
      )}
      {(isSelf || account.role === 'owner') && (
        <p className="border-t border-line p-4 text-sm text-muted">Аккаунт владельца управляется в профиле и скриптом create-owner.</p>
      )}
    </details>
  );
}
