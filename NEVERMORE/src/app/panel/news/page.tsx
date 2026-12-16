import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { requirePagePermission, toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { listPanelNews } from '@/features/news/news.service';
import { createNewsAction } from '@/features/news/news.actions';
import { listPanelTournaments } from '@/features/tournaments/tournaments.service';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function PanelNewsPage() {
  const user = await requirePagePermission('news.manage', '/panel/news');
  const [news, tournaments] = await Promise.all([listPanelNews(user), listPanelTournaments(user)]);
  const platform = can(toActor(user), 'news.platform');
  const options = [
    ...(platform ? [{ value: '', label: 'Общая новость площадки' }] : []),
    ...tournaments.map((t) => ({ value: t.id, label: t.title })),
  ];

  return (
    <div className="space-y-8">
      <UiPageHeader
        title="Новости"
        hint="Анонсы, итоги и изменения расписания. Новость турнира показывается на его странице и в общей ленте, когда турнир опубликован."
      />

      <UiCard as="section" className="space-y-4 p-5 md:p-6">
        <h2 className="nm-section-title">Новая новость</h2>
        {options.length === 0 ? (
          <p className="text-sm text-muted">Сначала создайте турнир: новости организатора привязываются к его турнирам.</p>
        ) : (
          <UiActionForm action={createNewsAction} submitLabel="Создать черновик" pendingText="Создаём…" fieldLabels={{ title: 'Заголовок', tournamentId: 'Турнир' }}>
            <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
              <UiInput label="Заголовок" name="title" required minLength={3} maxLength={140} placeholder="Финал Winter Cup переносится на субботу" />
              <UiSelect label="Где показывать" name="tournamentId" options={options} defaultValue={platform ? '' : options[0]?.value} />
            </div>
          </UiActionForm>
        )}
      </UiCard>

      {news.length === 0 ? (
        <StateEmpty title="Новостей пока нет" hint="Создайте черновик — текст, обложку и публикацию настроите в редакторе." />
      ) : (
        <ul className="space-y-2">
          {news.map((n) => (
            <li key={n.id}>
              <Link href={`/panel/news/${n.id}`} className="nm-edge flex items-center gap-4 rounded-card p-3 transition duration-200 hover:-translate-y-px hover:shadow-lift">
                <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-accent-deep to-bg">
                  {n.coverUrl && <img src={n.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{n.title}</div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                    <span>{n.tournamentTitle ?? 'Вся площадка'}</span>
                    <span>{n.publishedAt ? `опубликовано ${formatDateTime(n.publishedAt)}` : `изменено ${formatDateTime(n.updatedAt)}`}</span>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  {n.pinned && <UiBadge tone="gold">Закреплена</UiBadge>}
                  <UiBadge tone={n.status === 'published' ? 'ok' : 'muted'}>{n.status === 'published' ? 'На сайте' : 'Черновик'}</UiBadge>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
