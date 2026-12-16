'use client';

import { useFormState } from 'react-dom';
import { UiInput } from '@/components/ui/UiInput';
import { UiSubmitButton } from '@/components/ui/UiSubmitButton';
import { UiConfirmSubmit } from '@/components/ui/UiConfirmSubmit';
import { UiFormMessage } from '@/components/ui/UiFormMessage';
import { UiCopyButton } from '@/components/ui/UiCopyButton';
import { changePasswordAction, revokeOtherSessionsAction, revokeSessionAction } from '@/features/auth/auth.actions';
import { issueLinkCodeAction, unlinkTelegramAction } from '@/features/telegram-link/telegram-link.actions';
import { formatDateTime } from '@/lib/helpers.format';
import type { ActiveSessionInfo } from '@/features/auth/auth.types';

export function ChangePasswordForm() {
  const [state, action] = useFormState(changePasswordAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="space-y-4">
      <UiInput label="Текущий пароль" name="currentPassword" type="password" autoComplete="current-password" required error={fe?.currentPassword} />
      <UiInput label="Новый пароль" name="newPassword" type="password" autoComplete="new-password" minLength={10} required hint="Не короче 10 символов. Лучше — фраза из нескольких слов." error={fe?.newPassword} />
      <UiInput label="Повторите новый пароль" name="confirmPassword" type="password" autoComplete="new-password" required error={fe?.confirmPassword} />
      <UiFormMessage state={state} />
      <UiSubmitButton>Сменить пароль</UiSubmitButton>
    </form>
  );
}

export function TelegramLinkPanel({ linked, username, botUsername }: { linked: boolean; username: string | null; botUsername: string }) {
  const [codeState, issue] = useFormState(issueLinkCodeAction, null);
  const [unlinkState, unlink] = useFormState(unlinkTelegramAction, null);
  if (linked) {
    return (
      <div className="space-y-3">
        <p className="text-sm">
          Привязан аккаунт <span className="font-semibold text-hi">{username ? `@${username}` : 'Telegram'}</span>. Команды бота работают в чатах, где вы администратор.
        </p>
        <form action={unlink} className="space-y-3">
          <UiFormMessage state={unlinkState} />
          <UiConfirmSubmit label="Отвязать Telegram" confirmLabel="Отвязать" />
        </form>
      </div>
    );
  }
  const code = codeState?.ok ? codeState.data : undefined;
  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-white/85">
        <li>Получите одноразовый код (действует 10 минут).</li>
        <li>
          Откройте личный чат с ботом{' '}
          <a href={`https://t.me/${botUsername}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-text underline">
            @{botUsername}
          </a>{' '}
          и отправьте команду.
        </li>
      </ol>
      {code && (
        <div className="space-y-2 rounded-2xl border border-accent/40 bg-accent/10 p-4">
          <div className="text-xs text-muted">Отправьте боту:</div>
          <code className="block select-all font-mono text-2xl font-bold tracking-wider">/link {code.code}</code>
          <div className="text-xs text-muted">Действует до {formatDateTime(code.expiresAt)} МСК. Никому не пересылайте код.</div>
          <UiCopyButton value={`/link ${code.code}`} label="Скопировать команду" />
        </div>
      )}
      <form action={issue} className="space-y-3">
        {codeState && !codeState.ok && <UiFormMessage state={codeState} />}
        <UiSubmitButton variant={code ? 'ghost' : 'primary'} pendingText="Создаём код…">
          {code ? 'Новый код' : 'Получить код'}
        </UiSubmitButton>
      </form>
    </div>
  );
}

function describeAgent(ua: string | null): string {
  if (!ua) return 'Неизвестное устройство';
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Устройство';
  const browser = /Edg\//.test(ua) ? 'Edge' : /YaBrowser/.test(ua) ? 'Яндекс Браузер' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'браузер';
  return `${browser}, ${os}`;
}

function RevokeOne({ sessionId }: { sessionId: string }) {
  const [state, action] = useFormState(revokeSessionAction, null);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="sessionId" value={sessionId} />
      <UiSubmitButton variant="ghost" pendingText="…" className="text-xs">
        Завершить
      </UiSubmitButton>
      {state && !state.ok && <span className="text-xs text-danger">{state.error}</span>}
    </form>
  );
}

export function SessionsList({ sessions }: { sessions: ActiveSessionInfo[] }) {
  const [state, revokeOthers] = useFormState(revokeOtherSessionsAction, null);
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-line/60 rounded-2xl border border-line">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">
                {describeAgent(s.userAgent)} {s.isCurrent && <span className="ml-1 text-xs font-normal text-ok">· это устройство</span>}
              </div>
              <div className="text-xs text-muted">
                Вход {formatDateTime(s.createdAt)} · активность {formatDateTime(s.lastSeenAt)}
                {s.ip && s.ip !== 'unknown' ? ` · IP ${s.ip}` : ''}
              </div>
            </div>
            {!s.isCurrent && <RevokeOne sessionId={s.id} />}
          </li>
        ))}
      </ul>
      {sessions.length > 1 && (
        <form action={revokeOthers} className="space-y-3">
          <UiFormMessage state={state} />
          <UiConfirmSubmit label="Завершить все, кроме этой" confirmLabel="Завершить" variant="ghost" />
        </form>
      )}
    </div>
  );
}
