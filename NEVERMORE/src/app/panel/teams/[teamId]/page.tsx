import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { TeamFields } from '@/components/panel/TeamFields';
import { loadOr404, requirePageUser } from '@/features/auth/auth.guards';
import { getTeamCard } from '@/features/teams/teams.service';
import { deleteTeamAction, removeTeamLogoAction, setTeamCaptainsAction, updateTeamAction, uploadTeamLogoAction } from '@/features/teams/teams.actions';
import { slotNumberLabel } from '@/lib/helpers.format';
import { TeamStatsCard } from '@/components/public/TeamStatsCard';
import { getTeamStats } from '@/features/team-stats/team-stats.service';

export const dynamic = 'force-dynamic';

export default async function TeamCardPage({ params, searchParams }: { params: { teamId: string }; searchParams: { created?: string } }) {
  const user = await requirePageUser(`/panel/teams/${params.teamId}`);
  const team = await loadOr404(() => getTeamCard(user, params.teamId));
  const stats = await getTeamStats(params.teamId).catch(() => null);
  const primary = team.captains?.find((c) => c.isPrimary) ?? null;
  const extra = team.captains?.find((c) => !c.isPrimary) ?? null;

  return (
    <div className="space-y-6">
      <Link href="/panel/teams" className="text-sm text-muted hover:text-white">
        ← Библиотека команд
      </Link>
      {searchParams.created && (
        <p role="status" className="rounded-card border border-ok/30 bg-ok/10 p-4 text-sm text-ok">
          Команда добавлена. Загрузите логотип и укажите капитана — это пригодится для баннера группы и связи через бота.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <TeamAvatar tag={team.tag} logoUrl={team.logoUrl} size={72} />
        <UiPageHeader eyebrow={`[${team.tag}]`} title={team.name} hint={team.aliases.length > 0 ? `Алиасы: ${team.aliases.join(', ')}` : undefined} />
      </div>

      {stats && (
        <UiCard as="section" className="p-5 md:p-6">
          <TeamStatsCard stats={stats} />
          <p className="mt-4 text-xs text-muted">По опубликованным играм всех турниров площадки. Отказ «не сможем сыграть» надёжность не снижает, неявка на стадию — снижает.</p>
        </UiCard>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <UiCard as="section" className="space-y-3 p-6">
            <h2 className="text-lg font-bold">Участие в турнирах</h2>
            {team.history.length === 0 ? (
              <p className="text-sm text-muted">Команда пока не стоит ни в одной группе доступных вам турниров.</p>
            ) : (
              <ul className="divide-y divide-line/60">
                {team.history.map((h) => (
                  <li key={`${h.groupId}-${h.slotNumber}`} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                    <span className="font-semibold">{h.tournamentTitle}</span>
                    <span className="text-muted">
                      {h.stageName} · {h.groupName} · слот {slotNumberLabel(h.slotNumber)}
                    </span>
                    <Link href={`/panel/tournaments/${h.tournamentId}/groups/${h.groupId}`} className="ml-auto text-accent-text hover:underline">
                      Группа →
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </UiCard>

          {team.canEdit ? (
            <UiCard as="section" className="space-y-4 p-6">
              <h2 className="text-lg font-bold">Карточка</h2>
              <UiActionForm action={updateTeamAction} submitLabel="Сохранить" fieldLabels={{ name: 'Название', tag: 'Тег', aliases: 'Алиасы', note: 'Заметка' }}>
                <input type="hidden" name="teamId" value={team.id} />
                <TeamFields idPrefix="team" defaults={{ name: team.name, tag: team.tag, aliases: team.aliases, note: team.note }} />
              </UiActionForm>
            </UiCard>
          ) : (
            <p className="rounded-card border border-line bg-card p-4 text-sm text-muted">
              Карточку меняют владелец платформы, её автор и организатор турнира, где команда стоит в слоте. Вписывать команду в свои группы вы можете.
            </p>
          )}
        </div>

        <div className="space-y-6">
          <UiCard as="section" className="space-y-3 p-5">
            <h2 className="font-bold">Капитаны</h2>
            {team.captains === null ? (
              <p className="text-sm text-muted">Контакты капитанов видят владелец платформы и организатор турнира, где играет команда.</p>
            ) : (
              <>
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Основной</dt>
                    <dd>{primary ? (primary.username ? `@${primary.username}` : `ID ${primary.telegramUserId}`) : '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Доп. кеп</dt>
                    <dd>{extra ? (extra.username ? `@${extra.username}` : `ID ${extra.telegramUserId}`) : '—'}</dd>
                  </div>
                </dl>
                {team.canEdit && (
                  <details className="rounded-2xl border border-line bg-bg/30 p-3">
                    <summary className="cursor-pointer text-sm font-semibold">Изменить капитанов</summary>
                    <div className="pt-3">
                      <UiActionForm
                        action={setTeamCaptainsAction}
                        submitLabel="Сохранить капитанов"
                        fieldLabels={{ primaryUsername: 'Основной', primaryTelegramId: 'ID основного', extraUsername: 'Доп. кеп', extraTelegramId: 'ID доп. кепа' }}
                      >
                        <input type="hidden" name="teamId" value={team.id} />
                        <UiInput label="Основной @username" name="primaryUsername" maxLength={33} defaultValue={primary?.username ?? ''} placeholder="@captain" />
                        <UiInput
                          label="Telegram ID основного"
                          name="primaryTelegramId"
                          inputMode="numeric"
                          maxLength={15}
                          defaultValue={primary?.telegramUserId ?? ''}
                          hint="Необязательно: бот узнает ID сам, когда капитан нажмёт /start"
                        />
                        <UiInput label="Доп. кеп @username" name="extraUsername" maxLength={33} defaultValue={extra?.username ?? ''} />
                        <UiInput label="Telegram ID доп. кепа" name="extraTelegramId" inputMode="numeric" maxLength={15} defaultValue={extra?.telegramUserId ?? ''} />
                      </UiActionForm>
                    </div>
                  </details>
                )}
                {team.createdByUsername && <p className="text-xs text-muted">Карточку создал: {team.createdByUsername}</p>}
              </>
            )}
          </UiCard>

          <UiCard as="section" className="space-y-3 p-5">
            <h2 className="font-bold">Логотип</h2>
            {team.logoUrl ? (
              <div className="flex items-center gap-3">
                <img src={team.logoUrl} alt={`Логотип ${team.name}`} className="h-24 w-24 rounded-2xl border border-line object-contain" />
                <a href={team.logoUrl} target="_blank" rel="noopener noreferrer" download className="text-sm text-accent-text hover:underline">
                  Скачать
                </a>
              </div>
            ) : (
              <p className="text-sm text-warn">Логотипа нет — на баннере группы будет тег.</p>
            )}
            {team.canEdit && (
              <>
                <UiActionForm action={uploadTeamLogoAction} submitLabel={team.logoUrl ? 'Заменить' : 'Загрузить'} pendingText="Загружаем…" variant="ghost" resetOnSuccess>
                  <input type="hidden" name="teamId" value={team.id} />
                  <label className="block text-sm">
                    <span className="sr-only">Файл логотипа</span>
                    <input name="file" type="file" required accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white" />
                  </label>
                  <p className="text-xs text-muted">PNG, JPG или WEBP до 3 МБ, минимум 64×64. Сохраняется PNG до 512×512 без метаданных.</p>
                </UiActionForm>
                {team.logoUrl && (
                  <UiActionForm action={removeTeamLogoAction} submitLabel="Удалить логотип" variant="subtle" confirmLabel="Удалить">
                    <input type="hidden" name="teamId" value={team.id} />
                  </UiActionForm>
                )}
              </>
            )}
          </UiCard>

          {team.canDelete && (
            <UiCard as="section" className="space-y-3 border-danger/30 p-5">
              <h2 className="font-bold text-danger">Удаление карточки</h2>
              <p className="text-sm text-muted">Возможно, только если команда не стоит в слотах и у неё нет результатов игр.</p>
              <UiActionForm action={deleteTeamAction} submitLabel="Удалить команду" variant="danger" confirmLabel="Удалить навсегда">
                <input type="hidden" name="teamId" value={team.id} />
              </UiActionForm>
              {team.history.length > 0 && <UiBadge tone="warn">Сейчас команда в группах — удаление будет отклонено</UiBadge>}
            </UiCard>
          )}
        </div>
      </div>
    </div>
  );
}
