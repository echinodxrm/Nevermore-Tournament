import { UiCard } from '@/components/ui/UiCard';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { AccountCard, CreateAccountForm } from '@/components/panel/forms/AccountForms';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listAccounts } from '@/features/accounts/accounts.service';

export const dynamic = 'force-dynamic';

export default async function AccountsPage() {
  const user = await requirePagePermission('accounts.manage', '/panel/accounts');
  const accounts = await listAccounts();
  return (
    <div className="space-y-6">
      <UiPageHeader title="Аккаунты" hint="Организаторы, судьи и помощники. Отключение и сброс пароля сразу завершают все сессии пользователя." />
      {accounts.length === 0 ? (
        <StateEmpty title="Аккаунтов нет" hint="Создайте первого организатора формой ниже." />
      ) : (
        <div className="space-y-3">
          {accounts.map((a) => (
            <AccountCard key={a.id} account={a} isSelf={a.id === user.id} />
          ))}
        </div>
      )}
      <UiCard as="section" className="space-y-4 p-6">
        <h2 className="text-lg font-bold">Новый аккаунт</h2>
        <CreateAccountForm />
      </UiCard>
    </div>
  );
}
