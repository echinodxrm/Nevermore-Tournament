'use client';

import { useFormState } from 'react-dom';
import { UiInput } from '@/components/ui/UiInput';
import { UiSubmitButton } from '@/components/ui/UiSubmitButton';
import { UiFormMessage } from '@/components/ui/UiFormMessage';
import { loginAction } from '@/features/auth/auth.actions';

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useFormState(loginAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="space-y-4" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <UiInput label="Логин" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required error={fe?.username} />
      <UiInput label="Пароль" name="password" type="password" autoComplete="current-password" required error={fe?.password} />
      <UiFormMessage state={state} />
      <UiSubmitButton className="w-full" pendingText="Входим…">
        Войти
      </UiSubmitButton>
    </form>
  );
}
