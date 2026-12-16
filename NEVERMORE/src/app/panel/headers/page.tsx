import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { HeaderUploadFields } from '@/components/panel/media/HeaderUploadFields';
import { requirePagePermission, toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { listHeaders, MAX_HEADERS_PER_USER } from '@/features/media/media-library.service';
import { deleteHeaderAction, purgeHeadersAction, renameHeaderAction, uploadHeaderAction } from '@/features/media/media.actions';
import { formatShortDate } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

function sizeLabel(bytes: number | null): string {
  if (!bytes) return '';
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.round(bytes / 1024)} КБ`;
}

export default async function HeadersLibraryPage({ searchParams }: { searchParams: { filter?: string } }) {
  const user = await requirePagePermission('tournament.create', '/panel/headers');
  const manager = can(toActor(user), 'media.manage');
  const all = await listHeaders(user);
  const filter = searchParams.filter === 'unused' ? 'unused' : searchParams.filter === 'used' ? 'used' : 'all';
  const headers = all.filter((h) => (filter === 'unused' ? h.usedBy.length === 0 : filter === 'used' ? h.usedBy.length > 0 : true));
  const unused = all.filter((h) => h.usedBy.length === 0).length;
  const totalBytes = all.reduce((n, h) => n + (h.bytes ?? 0), 0);

  return (
    <div className="space-y-6">
      <UiPageHeader
        eyebrow="Библиотека"
        title="Шапки турниров"
        hint={
          manager
            ? 'Все загруженные шапки платформы. Файлы хранятся, пока вы их не удалите — снятие шапки с турнира файл не стирает.'
            : `Ваши загруженные шапки — ставьте их в любой свой турнир. Удаляет файлы только владелец платформы. Лимит: ${MAX_HEADERS_PER_USER}.`
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className="space-y-4">
          <nav aria-label="Фильтр шапок" className="flex flex-wrap gap-1.5">
            {[
              { key: 'all', label: `Все · ${all.length}` },
              { key: 'used', label: `В турнирах · ${all.length - unused}` },
              { key: 'unused', label: `Не используются · ${unused}` },
            ].map((f) => (
              <Link
                key={f.key}
                href={f.key === 'all' ? '/panel/headers' : `/panel/headers?filter=${f.key}`}
                aria-current={filter === f.key ? 'page' : undefined}
                className={`min-h-11 rounded-2xl px-4 py-2.5 text-sm font-medium transition ${filter === f.key ? 'bg-accent text-white' : 'border border-line text-muted hover:text-white'}`}
              >
                {f.label}
              </Link>
            ))}
          </nav>
          {headers.length === 0 ? (
            <StateEmpty title={all.length === 0 ? 'Шапок пока нет' : 'Под фильтр ничего не попало'} hint={all.length === 0 ? 'Загрузите первую шапку справа или прямо на странице турнира.' : undefined} />
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {headers.map((h) => (
                <li key={h.id}>
                  <UiCard className="overflow-hidden p-0">
                    <img src={h.url} alt={h.label ?? 'Шапка турнира'} loading="lazy" className="aspect-video w-full border-b border-line object-cover" />
                    <div className="space-y-3 p-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {h.usedBy.length > 0 ? <UiBadge tone="ok">В {h.usedBy.length} турн.</UiBadge> : <UiBadge tone="muted">Не используется</UiBadge>}
                        {h.width && h.height && (
                          <span className="text-xs tabular-nums text-muted">
                            {h.width}×{h.height}
                          </span>
                        )}
                        <span className="text-xs text-muted">{sizeLabel(h.bytes)}</span>
                        <span className="ml-auto text-xs text-muted">{formatShortDate(h.createdAt)}</span>
                      </div>
                      {manager && h.uploaderName && <div className="text-xs text-muted">Загрузил: {h.uploaderName}</div>}
                      {h.usedBy.length > 0 && (
                        <ul className="space-y-0.5 text-xs">
                          {h.usedBy.slice(0, 3).map((t) => (
                            <li key={t.id} className="truncate">
                              <Link href={`/panel/tournaments/${t.id}`} className="text-hi hover:underline">
                                {t.title}
                              </Link>
                            </li>
                          ))}
                          {h.usedBy.length > 3 && <li className="text-muted">и ещё {h.usedBy.length - 3}</li>}
                        </ul>
                      )}
                      <UiActionForm action={renameHeaderAction} submitLabel="Сохранить" variant="subtle" className="flex items-end gap-2" submitClassName="shrink-0">
                        <input type="hidden" name="assetId" value={h.id} />
                        <UiInput id={`label-${h.id}`} label="Подпись" hideLabel name="label" placeholder="Подпись, например «Лето 2026»" maxLength={60} defaultValue={h.label ?? ''} className="flex-1" />
                      </UiActionForm>
                      {manager && h.usedBy.length === 0 && (
                        <UiActionForm action={deleteHeaderAction} submitLabel="Удалить файл" variant="danger" confirmLabel="Удалить навсегда">
                          <input type="hidden" name="assetId" value={h.id} />
                        </UiActionForm>
                      )}
                    </div>
                  </UiCard>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-4">
          <UiCard className="space-y-3 p-5">
            <h2 className="font-bold">Загрузить шапку</h2>
            <UiActionForm action={uploadHeaderAction} submitLabel="Загрузить" pendingText="Загружаем…" resetOnSuccess fieldLabels={{ label: 'Подпись' }}>
              <HeaderUploadFields />
              <UiInput id="new-header-label" label="Подпись (необязательно)" name="label" maxLength={60} />
            </UiActionForm>
          </UiCard>
          {manager && (
            <UiCard className="space-y-3 border-danger/30 p-5">
              <h2 className="font-bold">Очистка</h2>
              <p className="text-sm text-muted">
                Всего {all.length} файлов · {sizeLabel(totalBytes) || '0 КБ'}. Удаляются только шапки, которые не стоят ни в одном турнире и старше указанного срока.
              </p>
              <UiActionForm action={purgeHeadersAction} submitLabel="Очистить неиспользуемые" variant="danger" confirmLabel={`Удалить неиспользуемые (${unused})`} fieldLabels={{ olderThanDays: 'Срок' }}>
                <UiInput id="purge-days" label="Старше, дней" name="olderThanDays" type="number" min={0} max={3650} defaultValue={7} inputMode="numeric" hint="0 — удалить все неиспользуемые" />
              </UiActionForm>
            </UiCard>
          )}
        </aside>
      </div>
    </div>
  );
}
