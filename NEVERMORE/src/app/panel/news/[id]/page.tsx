import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiTextarea } from '@/components/ui/UiTextarea';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { NewsBodyEditor } from '@/components/news/NewsBodyEditor';
import { loadOr404, requirePagePermission, toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { getPanelNews } from '@/features/news/news.service';
import { deleteNewsAction, pinNewsAction, publishNewsAction, updateNewsAction, uploadNewsCoverAction } from '@/features/news/news.actions';
import { listPanelTournaments } from '@/features/tournaments/tournaments.service';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function PanelNewsEditPage({ params }: { params: { id: string } }) {
  const user = await requirePagePermission('news.manage', `/panel/news/${params.id}`);
  const [n, tournaments] = await Promise.all([loadOr404(() => getPanelNews(user, params.id)), listPanelTournaments(user)]);
  const platform = can(toActor(user), 'news.platform');
  const options = [
    ...(platform || n.tournamentId === null ? [{ value: '', label: 'Общая новость площадки' }] : []),
    ...tournaments.map((t) => ({ value: t.id, label: t.title })),
  ];
  const published = n.status === 'published';

  return (
    <div className="space-y-6">
      <Link href="/panel/news" className="text-sm text-muted transition-colors hover:text-white">
        ← Все новости
      </Link>
      <UiPageHeader
        title={n.title}
        hint={published ? `На сайте с ${formatDateTime(n.publishedAt ?? n.updatedAt)} МСК` : 'Черновик: зрители его не видят'}
        actions={
          published ? (
            <Link href={`/news/${n.slug}`} className="text-sm font-semibold text-accent-text underline-offset-4 hover:underline">
              Открыть на сайте
            </Link>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <UiCard as="section" className="space-y-4 p-5 md:p-6">
          <UiActionForm action={updateNewsAction} submitLabel="Сохранить" fieldLabels={{ title: 'Заголовок', lead: 'Подводка', body: 'Текст', tournamentId: 'Турнир' }}>
            <input type="hidden" name="newsId" value={n.id} />
            <UiInput label="Заголовок" name="title" required minLength={3} maxLength={140} defaultValue={n.title} />
            <UiTextarea label="Подводка" name="lead" rows={2} maxLength={300} defaultValue={n.lead} hint="Одно-два предложения: видны в ленте и в превью ссылки" />
            <NewsBodyEditor defaultValue={n.body} />
            <UiSelect label="Где показывать" name="tournamentId" options={options} defaultValue={n.tournamentId ?? ''} />
          </UiActionForm>
        </UiCard>

        <div className="space-y-4">
          <UiCard className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="nm-section-title">Публикация</h2>
              <UiBadge tone={published ? 'ok' : 'muted'} dot={published}>
                {published ? 'На сайте' : 'Черновик'}
              </UiBadge>
            </div>
            <UiActionForm action={publishNewsAction} submitLabel={published ? 'Снять с сайта' : 'Опубликовать'} variant={published ? 'ghost' : 'primary'} submitClassName="w-full">
              <input type="hidden" name="newsId" value={n.id} />
              <input type="hidden" name="publish" value={published ? '0' : '1'} />
            </UiActionForm>
            {platform && (
              <UiActionForm action={pinNewsAction} submitLabel="Сохранить закрепление" variant="subtle" submitClassName="w-full">
                <input type="hidden" name="newsId" value={n.id} />
                <UiCheckbox label="Закрепить вверху ленты" name="pinned" defaultChecked={n.pinned} />
              </UiActionForm>
            )}
          </UiCard>

          <UiCard className="space-y-3 p-5">
            <h2 className="nm-section-title">Обложка</h2>
            <div className="aspect-[16/9] overflow-hidden rounded-xl bg-gradient-to-br from-accent-deep to-bg ring-1 ring-inset ring-white/10">
              {n.coverUrl ? <img src={n.coverUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-xs text-muted">Без обложки</div>}
            </div>
            <UiActionForm action={uploadNewsCoverAction} submitLabel="Загрузить" pendingText="Загружаем…" variant="subtle" submitClassName="w-full">
              <input type="hidden" name="newsId" value={n.id} />
              <UiInput label="Файл PNG, JPG или WEBP" name="file" type="file" accept="image/png,image/jpeg,image/webp" required hint="Лучше 1600×900, до 5 МБ" />
            </UiActionForm>
          </UiCard>

          <UiCard className="space-y-3 p-5">
            <h2 className="nm-section-title">Удаление</h2>
            <p className="text-sm text-muted">Новость и обложка удалятся навсегда. Запись останется в журнале действий.</p>
            <UiActionForm action={deleteNewsAction} submitLabel="Удалить новость" variant="danger" confirmLabel="Удалить навсегда" submitClassName="w-full">
              <input type="hidden" name="newsId" value={n.id} />
            </UiActionForm>
          </UiCard>
        </div>
      </div>
    </div>
  );
}
