import { UiCard } from '@/components/ui/UiCard';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { ChangePasswordForm, SessionsList, TelegramLinkPanel } from '@/components/panel/forms/ProfileForms';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listActiveSessions } from '@/features/auth/auth.service';
import { getTelegramLinkState } from '@/features/telegram-link/telegram-link.service';
import { getServerEnv } from '@/config/env.config';
import { ROLE_LABELS } from '@/features/roles/permissions.policy';
import { logoutAction } from '@/features/auth/auth.actions';
import { uiButtonClass } from '@/components/ui/UiButton';

export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const user = await requirePagePermission('profile.manage', '/panel/profile');
  const [sessions, telegram] = await Promise.all([listActiveSessions(user), getTelegramLinkState(user)]);
  return (
    <div className="space-y-6">
      <UiPageHeader eyebrow={ROLE_LABELS[user.role]} title={user.displayName ?? user.username} hint={`Логин: ${user.username}`} />
      <UiCard as="section" className="space-y-4 p-6">
        <h2 id="telegram" className="scroll-mt-24 text-lg font-bold">
          Telegram
        </h2>
        <TelegramLinkPanel
          linked={telegram.linked}
          username={telegram.linked ? telegram.username : null}
          botUsername={getServerEnv().TELEGRAM_BOT_USERNAME}
        />
      </UiCard>
      <UiCard as="section" className="space-y-4 p-6">
        <h2 className="text-lg font-bold">Пароль</h2>
        <p className="text-sm text-muted">После смены пароля все остальные устройства будут разлогинены.</p>
        <ChangePasswordForm />
      </UiCard>
      <UiCard as="section" className="space-y-4 p-6">
        <h2 className="text-lg font-bold">Активные сессии</h2>
        <SessionsList sessions={sessions} />
      </UiCard>
      <form action={logoutAction} className="md:hidden">
        <button type="submit" className={uiButtonClass('ghost', 'w-full')}>
          Выйти из аккаунта
        </button>
      </form>
    </div>
  );
}
