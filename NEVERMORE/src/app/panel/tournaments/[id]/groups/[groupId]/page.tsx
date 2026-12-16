import { CoverArt } from '@/components/panel/arena/CoverArt';
import { SlotMeter } from '@/components/panel/arena/SlotMeter';
import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { uiButtonClass } from '@/components/ui/UiButton';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { GroupStatusBadge, MatchStatusBadge } from '@/components/public/StatusBadges';
import { GroupFields, StructureDatalists } from '@/components/panel/StructureFields';
import { SlotBoard } from '@/components/panel/slots/SlotBoard';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { getGroupBoard } from '@/features/slots/slots.service';
import { deleteGroupAction, setGroupStatusAction, updateGroupAction, updateMatchAction, setGroupAutoSlotFromAction } from '@/features/stages/stages.actions';
import { GROUP_NEXT_STEP, MATCH_STATUSES } from '@/features/stages/stages.types';
import { can, canInTournament } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { getTeamlistState } from '@/features/telegram/telegram-bindings.service';
import { getGroupLobbies } from '@/features/lobby/lobby.service';
import { GroupTelegramCard } from '@/components/panel/telegram/GroupTelegramCard';
import { MatchLobbyEditor } from '@/components/panel/telegram/MatchLobbyEditor';
import { OverlayLinksCard } from '@/components/panel/overlay/OverlayLinksCard';
import { GroupBannerCard } from '@/components/panel/banner/GroupBannerCard';
import { listBannerTargets } from '@/features/banners/group-banner.service';
import { GroupTicketsCard } from '@/components/panel/tickets/GroupTicketsCard';
import { listGroupTickets } from '@/features/tickets/ticket.service';
import { getServerEnv } from '@/config/env.config';
import { formatGroupStart, matchStatusLabel, toMskInputValue } from '@/lib/helpers.format';
import { gameRange } from '@/features/stages/schedule-templates';

export const dynamic = 'force-dynamic';

export default async function GroupPage({ params }: { params: { id: string; groupId: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/groups/${params.groupId}`);
  const [board, teamlist, lobbies, access, bannerTargets] = await loadOr404(() =>
    Promise.all([
      getGroupBoard(user, params.id, params.groupId),
      getTeamlistState(user, params.id, params.groupId),
      getGroupLobbies(user, params.id, params.groupId),
      requireTournamentAccess(user, params.id, 'tournament.view'),
      listBannerTargets(user, params.id, params.groupId),
    ]),
  );
  const canPublish = canInTournament(toActor(user), 'telegram.publish', access.context);
  const tickets = board.can.editSlots ? await listGroupTickets(user, params.id, params.groupId) : [];
  const { group, stage, slots, matches } = board;
  const next = GROUP_NEXT_STEP[group.status];
  const over = board.filled > group.capacity;
  const maps = [...new Set(matches.map((m) => m.mapName).filter((m): m is string => !!m))];
  const resultsHref = `/panel/tournaments/${params.id}/groups/${group.id}/results`;
  const saved = matches.filter((m) => m.resultsRevision > 0).length;

  return (
    <div className="space-y-6">
      <StructureDatalists />
      <Link href={`/panel/tournaments/${params.id}/stages`} className="text-sm text-muted hover:text-white">
        ← {stage.name}: все группы
      </Link>

      <section className="nm-edge overflow-hidden rounded-[24px] shadow-card">
        <CoverArt src={board.cover} className="min-h-[220px]">
          <div className="flex min-h-[220px] flex-col justify-end gap-4 p-5 md:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <GroupStatusBadge status={group.status} />
              {maps.map((m) => (
                <span key={m} className="rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold text-white/85 backdrop-blur-md">
                  {m}
                </span>
              ))}
            </div>
            <div>
              <div className="text-sm font-medium text-white/70">{stage.name}</div>
              <h2 className="font-display text-5xl font-black leading-none tracking-tight drop-shadow-lg">{group.name}</h2>
              <div className="mt-2 text-sm text-white/80">{formatGroupStart(group.startsAt)}</div>
            </div>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <div className="min-w-[14rem] flex-1 space-y-1.5">
                <SlotMeter capacity={group.capacity} filled={board.filled} confirmed={board.confirmed} />
                <div className="flex justify-between text-xs tabular-nums text-white/70">
                  <span>
                    <span className="font-bold text-white">{board.filled}</span>/{group.capacity} команд{over ? ' · перевес' : ''}
                  </span>
                  <span>подтвердили {board.confirmed}</span>
                </div>
              </div>
              <Link href={resultsHref} className={uiButtonClass('primary', 'min-h-12 px-6 text-base')}>
                🏆 Результаты · {saved}/{matches.length}
              </Link>
            </div>
          </div>
        </CoverArt>
        {over && (
          <p className="border-t border-warn/30 bg-warn/10 px-5 py-3 text-sm text-warn">
            Команд больше, чем мест ({board.filled}/{group.capacity}). Это разрешено, но проверьте лобби, баннер группы и резерв.
          </p>
        )}
      </section>

      <div className="grid gap-3 md:grid-cols-3">
        <UiCard className="space-y-2">
          <div className="nm-section-title">Подтверждения</div>
          <div className="text-2xl font-black tabular-nums">
            {board.confirmed}/{board.filled}
          </div>
          <div className="text-xs text-muted">{group.confirmDeadline ? `Дедлайн: ${formatGroupStart(group.confirmDeadline)}` : 'Без дедлайна'}</div>
        </UiCard>
        <UiCard className="space-y-2">
          <div className="nm-section-title">Матчи · {matches.length}</div>
          <div className="text-sm text-muted">
            {matches[0] ? `Матч 1 · ${formatGroupStart(matches[0].startsAt)}` : 'Игры появятся после настройки стадии'}
          </div>
          <Link href={resultsHref} className={uiButtonClass('ghost', 'w-full')}>
            Результаты · {saved}/{matches.length}
          </Link>
        </UiCard>
        <UiCard className="space-y-2">
          <div className="nm-section-title">Статус группы</div>
          {board.can.editStages && next ? (
            <UiActionForm action={setGroupStatusAction} submitLabel={next.label} className="space-y-2" submitClassName="w-full">
              <input type="hidden" name="tournamentId" value={params.id} />
              <input type="hidden" name="groupId" value={group.id} />
              <input type="hidden" name="status" value={next.to} />
            </UiActionForm>
          ) : (
            <p className="text-sm text-muted">{next ? 'Статус меняет организатор.' : 'Группа завершена.'}</p>
          )}
        </UiCard>
      </div>

      <SlotBoard
        tournamentId={params.id}
        groupId={group.id}
        capacity={group.capacity}
        slots={slots}
        siblings={board.siblings}
        canEdit={board.can.editSlots}
        canCreateTeams={can(toActor(user), 'team_library.edit')}
        nextStage={board.nextStage}
        canAdvance={board.can.editStages}
      />

      <GroupTelegramCard tournamentId={params.id} groupId={group.id} state={teamlist} canPublish={canPublish} botUsername={getServerEnv().TELEGRAM_BOT_USERNAME} />

      <GroupTicketsCard tournamentId={params.id} groupId={group.id} baseUrl={getServerEnv().APP_BASE_URL} tickets={tickets} />

      <GroupBannerCard tournamentId={params.id} groupId={group.id} filled={board.filled} capacity={group.capacity} targets={bannerTargets} canPublish={canPublish} />

      <OverlayLinksCard baseUrl={getServerEnv().APP_BASE_URL} groupId={group.id} />

      <UiCard as="section" className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Матчи</h2>
          <Link href={resultsHref} className={uiButtonClass('primary')}>
            Ввести результаты
          </Link>
        </div>
        {matches.length === 0 ? (
          <p className="text-sm text-muted">Игр нет: проверьте «Игр в каждой группе» в настройках стадии.</p>
        ) : (
          <ul className="divide-y divide-line/60">
            {matches.map((m) => (
              <li key={m.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">Матч {m.gameNumber}</span>
                  <span className="text-sm tabular-nums text-muted">
                    {m.startsAt ? `${formatGroupStart(m.startsAt).split(',')[0]}, ${gameRange(m.startsAt, board.stage.gameMinutes)} МСК` : formatGroupStart(null)}
                  </span>
                  {m.mapName && <UiBadge tone="hi">{m.mapName}</UiBadge>}
                  <MatchStatusBadge status={m.status} />
                  <span className="ml-auto text-xs text-muted">
                    {m.resultsRevision === 0
                      ? 'Нет результатов'
                      : m.finalizedRevision === null
                        ? `Ревизия ${m.resultsRevision} · не опубликовано`
                        : m.finalizedRevision === m.resultsRevision
                          ? `Опубликовано (ревизия ${m.finalizedRevision})${m.finalizeCount > 1 ? ' · обновлено' : ''}`
                          : `Есть неопубликованные правки (ревизия ${m.resultsRevision})`}
                  </span>
                </div>
                {lobbies.canEdit && (
                  <MatchLobbyEditor tournamentId={params.id} groupId={group.id} matchId={m.id} lobby={lobbies.lobbies[m.id]} hasBinding={lobbies.hasBinding} />
                )}
                {board.can.editStages && (
                  <details className="rounded-2xl border border-line bg-bg/30 p-3">
                    <summary className="cursor-pointer text-sm">Изменить время, карту или статус</summary>
                    <div className="pt-3">
                      <UiActionForm action={updateMatchAction} submitLabel="Сохранить матч" fieldLabels={{ startsAt: 'Время', mapName: 'Карта' }}>
                        <input type="hidden" name="tournamentId" value={params.id} />
                        <input type="hidden" name="groupId" value={group.id} />
                        <input type="hidden" name="matchId" value={m.id} />
                        <div className="grid gap-3 md:grid-cols-3">
                          <UiInput id={`m-start-${m.id}`} label="Время (МСК)" name="startsAt" type="datetime-local" defaultValue={toMskInputValue(m.startsAt)} hint="Сдвиг времени отметит матч «перенесён»" />
                          <UiInput id={`m-map-${m.id}`} label="Карта" name="mapName" maxLength={40} list="nm-map-presets" defaultValue={m.mapName ?? ''} />
                          <UiSelect id={`m-status-${m.id}`} label="Статус" name="status" defaultValue={m.status} options={MATCH_STATUSES.map((s) => ({ value: s, label: matchStatusLabel[s] }))} />
                        </div>
                      </UiActionForm>
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </UiCard>

      {board.can.editStages && (
        <details className="rounded-card border border-line bg-card p-5">
          <summary className="cursor-pointer font-bold">Настройки группы</summary>
          <div className="space-y-6 pt-4">
            <UiActionForm action={updateGroupAction} submitLabel="Сохранить группу" fieldLabels={{ name: 'Название', capacity: 'Мест', startsAt: 'Старт', confirmDeadline: 'Дедлайн', mapName: 'Карта' }}>
              <input type="hidden" name="tournamentId" value={params.id} />
              <input type="hidden" name="groupId" value={group.id} />
              <GroupFields
                idPrefix="edit-group"
                withStatus
                defaults={{
                  name: group.name,
                  capacity: group.capacity,
                  startsAt: group.startsAt,
                  mapName: group.mapName,
                  confirmDeadline: group.confirmDeadline,
                  status: group.status,
                }}
              />
              <p className="text-xs text-muted">Перенос старта сдвинет время несыгранных матчей и отметит их «перенесён».</p>
            </UiActionForm>
            <UiActionForm action={setGroupAutoSlotFromAction} submitLabel="Сохранить" variant="ghost" fieldLabels={{ autoSlotFrom: 'Авторегистрация со слота' }}>
              <input type="hidden" name="tournamentId" value={params.id} />
              <input type="hidden" name="groupId" value={group.id} />
              <UiInput
                label="Авторегистрация из чата — со слота"
                name="autoSlotFrom"
                id="auto-slot-from"
                type="number"
                min={1}
                max={group.capacity}
                defaultValue={group.autoSlotFrom}
                className="max-w-[12rem]"
                hint={`Бот вписывает засчитанные команды в слоты ${group.autoSlotFrom}–${group.capacity}. Меньшие номера — только вручную: в панели или «N Название | ТЕГ | @кеп» в теме тимлиста. Предел — вместимость группы.`}
              />
            </UiActionForm>
            <div className="space-y-2 border-t border-line pt-4">
              <p className="text-sm text-muted">Удаление группы убирает её слоты, матчи и результаты. Запись останется в журнале.</p>
              <UiActionForm action={deleteGroupAction} submitLabel="Удалить группу" variant="danger" confirmLabel="Удалить навсегда">
                <input type="hidden" name="tournamentId" value={params.id} />
                <input type="hidden" name="groupId" value={group.id} />
              </UiActionForm>
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
