import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { uiButtonClass } from '@/components/ui/UiButton';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { TournamentForm } from '@/components/panel/forms/TournamentForm';
import { TournamentDeleteForm, TournamentPublishForm } from '@/components/panel/forms/TournamentDangerZone';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { getPanelTournament } from '@/features/tournaments/tournaments.service';
import { removeTournamentBannerAction, setTournamentLinksAction, uploadTournamentBannerAction } from '@/features/tournaments/tournaments.actions';
import { UiInput } from '@/components/ui/UiInput';
import { listTournamentStages } from '@/features/stages/stages.service';
import { canInTournament } from '@/features/roles/permissions.policy';
import { stageStatusLabel } from '@/lib/helpers.format';
import { listHeadersForTournament } from '@/features/media/media-library.service';
import { HeaderPicker } from '@/components/panel/media/HeaderPicker';
import { HeaderUploadFields } from '@/components/panel/media/HeaderUploadFields';

export const dynamic = 'force-dynamic';

export default async function PanelTournamentPage({ params, searchParams }: { params: { id: string }; searchParams: { created?: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}`);
  const { tournament, stages, access } = await loadOr404(async () => {
    const t = await getPanelTournament(user, params.id);
    const s = await listTournamentStages(user, params.id);
    return { tournament: t, stages: s.stages, access: s.access };
  });
  const actor = toActor(user);
  const canEdit = canInTournament(actor, 'tournament.edit', access.context);
  const canPublish = canInTournament(actor, 'tournament.publish', access.context);
  const canDelete = canInTournament(actor, 'tournament.delete', access.context);
  const published = tournament.publishStatus === 'published';
  const base = `/panel/tournaments/${tournament.id}`;
  const headers = canEdit ? await listHeadersForTournament(user, tournament.id) : [];

  return (
    <div className="space-y-6">
      {searchParams.created && (
        <p role="status" className="rounded-card border border-ok/30 bg-ok/10 p-4 text-sm text-ok">
          Турнир создан черновиком. Добавьте стадии и группы, настройте очки и опубликуйте, когда будете готовы.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <UiCard as="section" className="space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Стадии</h2>
              <div className="flex flex-wrap gap-2">
                {stages.length > 0 && (
                  <a href={`${base}/export`} className={uiButtonClass('subtle')} download>
                    Итоги в Excel (CSV)
                  </a>
                )}
                <Link href={`${base}/stages`} className={uiButtonClass('ghost')}>
                  {stages.length === 0 ? 'Добавить стадию' : 'Управлять'}
                </Link>
              </div>
            </div>
            {stages.length === 0 ? (
              <p className="text-sm text-muted">Стадий пока нет. Начните с QUALIFICATIONS: создайте стадию, затем группы с временем старта.</p>
            ) : (
              <ul className="divide-y divide-line/60">
                {stages.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 py-2.5">
                    <span className="font-semibold">{s.name}</span>
                    {s.isFinal && <UiBadge tone="accent">Финал</UiBadge>}
                    <UiBadge tone={s.status === 'running' ? 'accent' : 'muted'}>{stageStatusLabel[s.status]}</UiBadge>
                    <span className="ml-auto text-sm tabular-nums text-muted">
                      {s.totals.groups} гр. · {s.totals.filled}/{s.totals.capacity} слотов
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </UiCard>
          {canEdit && (
            <UiCard as="section" className="space-y-4 p-6">
              <div>
                <h2 className="text-lg font-bold">Telegram турнира</h2>
                <p className="text-sm text-muted">Канал организатора виден на странице турнира. Капчат получают капитаны после регистрации (кто выбрал «ссылкой на капчат»).</p>
              </div>
              <UiActionForm action={setTournamentLinksAction} submitLabel="Сохранить ссылки">
                <input type="hidden" name="id" value={tournament.id} />
                <UiInput label="Канал или чат организатора" name="organizerUrl" defaultValue={tournament.organizerUrl ?? ''} placeholder="https://t.me/…" />
                <UiInput label="Капчат (приглашение)" name="captainChatUrl" defaultValue={tournament.captainChatUrl ?? ''} placeholder="https://t.me/+…" />
              </UiActionForm>
            </UiCard>
          )}
          <UiCard as="section" className="space-y-4 p-6">
            <h2 className="text-lg font-bold">Основное</h2>
            {canEdit ? <TournamentForm tournament={tournament} /> : <p className="text-sm text-muted">Редактировать турнир может только его организатор.</p>}
          </UiCard>
        </div>
        <div className="space-y-6">
          <UiCard as="section" className="space-y-3 p-6">
            <h2 className="font-bold">Шапка турнира</h2>
            {tournament.bannerUrl ? (
              <img src={tournament.bannerUrl} alt="Баннер турнира" className="aspect-video w-full rounded-2xl border border-line object-cover" />
            ) : (
              <p className="text-sm text-muted">Шапки нет — на сайте будет фирменный фон. Рекомендуется 1920×1080.</p>
            )}
            {canEdit && (
              <>
                <HeaderPicker tournamentId={tournament.id} headers={headers} currentPath={tournament.bannerPath} />
                <UiActionForm action={uploadTournamentBannerAction} submitLabel="Загрузить новую" pendingText="Загружаем…" variant="ghost" resetOnSuccess>
                  <input type="hidden" name="id" value={tournament.id} />
                  <HeaderUploadFields />
                </UiActionForm>
                {tournament.bannerUrl && (
                  <UiActionForm action={removeTournamentBannerAction} submitLabel="Снять шапку" variant="subtle" confirmLabel="Снять (файл останется в библиотеке)">
                    <input type="hidden" name="id" value={tournament.id} />
                  </UiActionForm>
                )}
              </>
            )}
          </UiCard>
          {canPublish && (
            <UiCard as="section" className="space-y-3 p-6">
              <h2 className="font-bold">Публикация</h2>
              <TournamentPublishForm id={tournament.id} published={published} />
            </UiCard>
          )}
          {canDelete && (
            <UiCard as="section" className="space-y-3 border-danger/30 p-6">
              <h2 className="font-bold text-danger">Удаление</h2>
              <TournamentDeleteForm id={tournament.id} />
            </UiCard>
          )}
        </div>
      </div>
    </div>
  );
}
