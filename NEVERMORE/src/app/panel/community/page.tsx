import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listModeration } from '@/features/community/lfg.service';
import { moderateLfgAction } from '@/features/community/lfg.actions';
import { REPORT_LABELS } from '@/features/community/lfg.schemas';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function CommunityModerationPage() {
  const user = await requirePagePermission('community.moderate', '/panel/community');
  const posts = await listModeration(user);
  return (
    <div className="space-y-6">
      <UiPageHeader title="Поиск команды: модерация" hint="Объявления с жалобами. Три жалобы скрывают объявление автоматически, пока вы его не проверите. Постоянный бан автора — в «Бан-листе» площадки по Telegram ID." />
      {posts.length === 0 ? (
        <StateEmpty title="Жалоб нет" hint="Здесь появятся объявления, на которые пожаловались игроки." />
      ) : (
        <UiCard className="p-0">
          <ul className="divide-y divide-line/60">
            {posts.map((p) => {
              const reasons = [...new Set(p.reasons)].map((r) => REPORT_LABELS[r as keyof typeof REPORT_LABELS] ?? r).join(', ');
              return (
                <li key={p.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <UiBadge tone={p.status === 'hidden' ? 'danger' : p.status === 'active' ? 'warn' : 'muted'}>{p.status === 'hidden' ? 'Скрыто' : p.status === 'active' ? 'Активно' : 'Закрыто'}</UiBadge>
                    <span className="font-semibold">{p.title}</span>
                    <span className="text-muted">жалоб: {p.reports}</span>
                    {reasons && <span className="text-muted">({reasons})</span>}
                    <span className="ml-auto text-xs text-muted">
                      {p.authorUsername ? `@${p.authorUsername} · ` : ''}
                      {formatDateTime(p.createdAt)}
                    </span>
                  </div>
                  {p.body && <p className="whitespace-pre-line text-sm text-white/80">{p.body}</p>}
                  <div className="flex flex-wrap gap-2">
                    {(['hide', 'restore', 'delete'] as const)
                      .filter((a) => (a === 'hide' ? p.status !== 'hidden' : a === 'restore' ? p.status === 'hidden' || p.reports > 0 : true))
                      .map((a) => (
                        <UiActionForm
                          key={a}
                          action={moderateLfgAction}
                          submitLabel={a === 'hide' ? 'Скрыть' : a === 'restore' ? 'Восстановить' : 'Удалить'}
                          variant={a === 'delete' ? 'danger' : 'subtle'}
                          confirmLabel={a === 'delete' ? 'Удалить навсегда' : undefined}
                          className="flex"
                        >
                          <input type="hidden" name="postId" value={p.id} />
                          <input type="hidden" name="action" value={a} />
                        </UiActionForm>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </UiCard>
      )}
    </div>
  );
}
