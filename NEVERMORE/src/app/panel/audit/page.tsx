import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { uiButtonClass } from '@/components/ui/UiButton';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listAudit } from '@/features/audit/audit.service';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Вход',
  'auth.login_failed': 'Неудачный вход',
  'auth.logout': 'Выход',
  'auth.password_changed': 'Смена пароля',
  'auth.session_revoked': 'Завершение сессии',
  'auth.sessions_revoked_others': 'Завершение других сессий',
  'account.created': 'Создан аккаунт',
  'account.enabled': 'Аккаунт включён',
  'account.disabled': 'Аккаунт отключён',
  'account.subscription_changed': 'Изменена подписка',
  'account.password_reset': 'Сброс пароля',
  'telegram.link': 'Привязка Telegram',
  'telegram.unlink': 'Отвязка Telegram',
  'telegram.link_code_issued': 'Выдан код привязки',
  'tournament.created': 'Создан турнир',
  'tournament.updated': 'Изменён турнир',
  'tournament.published': 'Турнир опубликован',
  'tournament.unpublished': 'Турнир скрыт',
  'tournament.deleted': 'Удалён турнир',
};

const PAGE = 100;

export default async function AuditPage({ searchParams }: { searchParams: { before?: string } }) {
  await requirePagePermission('audit.view_all', '/panel/audit');
  const before = searchParams.before && /^\d{1,18}$/.test(searchParams.before) ? Number(searchParams.before) : undefined;
  const rows = await listAudit({ limit: PAGE, beforeId: before });
  const last = rows.at(-1);
  return (
    <div className="space-y-6">
      <UiPageHeader title="Журнал действий" hint="Входы, изменения аккаунтов, подписок и турниров. Секреты в журнал не пишутся." />
      {rows.length === 0 ? (
        <StateEmpty title="Записей нет" hint="Действия появятся здесь автоматически." />
      ) : (
        <UiCard className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr className="border-b border-line">
                <th scope="col" className="p-3 font-semibold">Время (МСК)</th>
                <th scope="col" className="p-3 font-semibold">Кто</th>
                <th scope="col" className="p-3 font-semibold">Действие</th>
                <th scope="col" className="p-3 font-semibold">Объект</th>
                <th scope="col" className="p-3 font-semibold">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap p-3 tabular-nums text-muted">{formatDateTime(r.created_at)}</td>
                  <td className="p-3">{r.app_users?.username ?? (r.actor_role ? r.actor_role : '—')}</td>
                  <td className="p-3">{ACTION_LABELS[r.action] ?? r.action}</td>
                  <td className="p-3 text-muted">
                    {r.object_type}
                    {r.object_id ? ` · ${r.object_id.slice(0, 8)}` : ''}
                  </td>
                  <td className="p-3 tabular-nums text-muted">{r.ip ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </UiCard>
      )}
      {rows.length === PAGE && last && (
        <Link href={`/panel/audit?before=${last.id}`} className={uiButtonClass('ghost')}>
          Показать раньше
        </Link>
      )}
    </div>
  );
}
