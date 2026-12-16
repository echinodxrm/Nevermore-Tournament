import { CoverArt } from '@/components/panel/arena/CoverArt';
import { GroupRow } from '@/components/panel/arena/GroupRow';
import { StagePill, stagePill } from '@/components/panel/arena/StatusGlyph';
import { StageCoverPicker } from '@/components/panel/arena/StageCoverPicker';
import { getPanelTournament } from '@/features/tournaments/tournaments.service';
import { listHeadersForTournament, type MediaHeader } from '@/features/media/media-library.service';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StructureWizard } from '@/components/panel/StructureWizard';
import { GroupFields, GroupScheduleFields, StageFields, StructureDatalists, scheduleOptions } from '@/components/panel/StructureFields';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { listTournamentStages } from '@/features/stages/stages.service';
import {
  createGroupAction,
  createGroupsBulkAction,
  createStageAction,
  createStructureAction,
  deleteStageAction,
  moveStageAction,
  refreshSnapshotAction,
  shiftStageGroupsAction,
  updateStageAction,
  setStageStreamAction,
} from '@/features/stages/stages.actions';
import { canInTournament } from '@/features/roles/permissions.policy';
import { formatDateTime, formatGroupStart, groupStatusLabel, stageStatusLabel } from '@/lib/helpers.format';
import type { PanelStage } from '@/features/stages/stages.types';
import { scheduleTemplatesForTournament } from '@/features/stages/schedule-templates.service';
import { groupTimeRange, templateGames, type ScheduleTemplate } from '@/features/stages/schedule-templates';

export const dynamic = 'force-dynamic';

const STAGE_LABELS = { name: 'Название', gamesCount: 'Игр', gameIntervalMinutes: 'Интервал', gameMinutes: 'Длительность', mapPreset: 'Карты', scheduleChoice: 'Шаблон времени' };
const GROUP_LABELS = { name: 'Название', capacity: 'Мест', startsAt: 'Старт', confirmDeadline: 'Дедлайн', mapName: 'Карта', scheduleChoice: 'Шаблон времени', startDate: 'Дата' };

function StageCard({
  stage,
  tournamentId,
  canEdit,
  isFirst,
  isLast,
  templates,
  fallbackCover,
  headers,
}: {
  stage: PanelStage;
  tournamentId: string;
  canEdit: boolean;
  isFirst: boolean;
  isLast: boolean;
  templates: readonly ScheduleTemplate[];
  fallbackCover: string | null;
  headers: MediaHeader[];
}) {
  const cover = stage.coverUrl ?? fallbackCover;
  const pill = stagePill(stage.status, stage.groups.length, stage.groups.filter((g) => !g.startsAt).length);
  const groupsWord = stage.totals.groups % 10 === 1 && stage.totals.groups % 100 !== 11 ? 'группа' : [2, 3, 4].includes(stage.totals.groups % 10) && ![12, 13, 14].includes(stage.totals.groups % 100) ? 'группы' : 'групп';
  return (
    <section className="nm-edge overflow-hidden rounded-[24px] shadow-card">
      <CoverArt src={cover} className="min-h-[190px]">
        <div className="flex min-h-[190px] flex-col justify-between gap-6 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <StagePill text={pill.text} tone={pill.tone} />
              {stage.isFinal && <span className="rounded-full border border-gold/40 bg-gold/15 px-3 py-1 text-sm font-semibold text-gold backdrop-blur-md">Финал</span>}
            </div>
            <span className="rounded-full bg-black/40 px-3 py-1 text-xs text-white/80 backdrop-blur-md">{stageStatusLabel[stage.status]}</span>
          </div>
          <div>
            <h2 className="font-display text-4xl font-black leading-none tracking-tight drop-shadow-lg sm:text-5xl">{stage.name}</h2>
            <p className="mt-2 text-sm tabular-nums text-white/75">
              {stage.totals.groups} {groupsWord} · {stage.totals.filled}/{stage.totals.capacity} слотов · {stage.gamesCount} игр
              {stage.gameMinutes ? ` по ${stage.gameMinutes} мин` : ` каждые ${stage.gameIntervalMinutes} мин`}
            </p>
          </div>
        </div>
      </CoverArt>
      <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/panel/tournaments/${tournamentId}/stages/${stage.id}/pipeline`}
          className="inline-flex min-h-11 items-center gap-3 rounded-2xl border border-line bg-raised/60 px-4 text-sm font-semibold transition-colors hover:border-accent/60"
        >
          <span aria-hidden className="grid h-7 w-7 place-items-center rounded-lg bg-white/5 text-accent-text">⇄</span>
          Команды стадии и регистрация
        </Link>
        <Link href={`/panel/tournaments/${tournamentId}/journal?stage=${stage.id}`} className="inline-flex min-h-11 items-center rounded-2xl border border-line px-4 text-sm font-medium text-muted transition-colors hover:text-white">
          Журнал стадии
        </Link>
        {canEdit && (
          <div className="ml-auto flex gap-1">
            {!isFirst && (
              <UiActionForm action={moveStageAction} submitLabel="↑" variant="subtle" pendingText="…" className="" submitClassName="min-w-11 px-3">
                <input type="hidden" name="tournamentId" value={tournamentId} />
                <input type="hidden" name="stageId" value={stage.id} />
                <input type="hidden" name="direction" value="up" />
              </UiActionForm>
            )}
            {!isLast && (
              <UiActionForm action={moveStageAction} submitLabel="↓" variant="subtle" pendingText="…" className="" submitClassName="min-w-11 px-3">
                <input type="hidden" name="tournamentId" value={tournamentId} />
                <input type="hidden" name="stageId" value={stage.id} />
                <input type="hidden" name="direction" value="down" />
              </UiActionForm>
            )}
          </div>
        )}
      </div>

      <p className="text-xs text-muted">
        {stage.pointsSnapshotAt
          ? `Очки зафиксированы снимком ${formatDateTime(stage.pointsSnapshotAt)} МСК — изменения шаблона не пересчитывают эту стадию.`
          : 'Снимок очков будет сделан при переводе стадии в «Идёт»; до этого таблицы считаются по текущим настройкам турнира.'}
      </p>

      {stage.groups.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">Групп нет. Добавьте одну группу или сразу несколько ниже.</p>
      ) : (
        <ul className="grid gap-x-4 gap-y-1 lg:grid-cols-2">
          {stage.groups.map((g, i) => (
            <GroupRow
              key={g.id}
              href={`/panel/tournaments/${tournamentId}/groups/${g.id}`}
              name={g.name}
              when={g.startsAt ? `${groupTimeRange(g.startsAt, stage)} МСК` : formatGroupStart(null)}
              status={g.status}
              capacity={g.capacity}
              filled={g.filled}
              confirmed={g.confirmed}
              cover={cover}
              index={i}
            />
          ))}
        </ul>
      )}

      {canEdit && (
        <div className="space-y-2">
          <details className="rounded-2xl border border-line bg-bg/30 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Добавить группу</summary>
            <div className="pt-4">
              <UiActionForm action={createGroupAction} submitLabel="Создать группу" pendingText="Создаём…" resetOnSuccess fieldLabels={GROUP_LABELS}>
                <input type="hidden" name="tournamentId" value={tournamentId} />
                <input type="hidden" name="stageId" value={stage.id} />
                <div className="space-y-4">
                  <GroupScheduleFields idPrefix={`ng-${stage.id}`} templates={templates} />
                  <GroupFields idPrefix={`ng-${stage.id}`} />
                </div>
              </UiActionForm>
            </div>
          </details>
          <details className="rounded-2xl border border-line bg-bg/30 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Создать несколько групп сразу</summary>
            <div className="pt-4">
              <UiActionForm
                action={createGroupsBulkAction}
                submitLabel="Создать группы"
                pendingText="Создаём…"
                fieldLabels={{
                  count: 'Количество',
                  capacity: 'Мест',
                  gapMinutes: 'Шаг',
                  firstStartsAt: 'Старт',
                  prefix: 'Префикс',
                  scheduleChoice: 'Расписание',
                  firstDate: 'Первый день',
                  perSlot: 'Групп в одно время',
                }}
              >
                <input type="hidden" name="tournamentId" value={tournamentId} />
                <input type="hidden" name="stageId" value={stage.id} />
                <div className="grid gap-4 rounded-2xl border border-accent/25 bg-accent/[0.04] p-4 md:grid-cols-[2fr_1fr_1fr]">
                  <UiSelect
                    id={`bg-schedule-${stage.id}`}
                    label="Расписание"
                    name="scheduleChoice"
                    defaultValue="pair:qual"
                    options={scheduleOptions(templates, { withPairs: true, emptyLabel: 'Вручную — старт и шаг ниже' })}
                    hint="«Вечер и ночь»: A — вечер, B — ночь, C — вечер следующего дня…"
                  />
                  <UiInput id={`bg-date-${stage.id}`} label="Первый день (МСК)" name="firstDate" type="date" />
                  <UiInput id={`bg-per-${stage.id}`} label="Групп в одно время" name="perSlot" type="number" min={1} max={10} defaultValue={1} hint="Несколько лобби параллельно" />
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                  <UiInput id={`bg-count-${stage.id}`} label="Сколько групп" name="count" type="number" min={1} max={50} defaultValue={9} required />
                  <UiSelect
                    id={`bg-naming-${stage.id}`}
                    label="Названия"
                    name="naming"
                    defaultValue="letters"
                    options={[
                      { value: 'letters', label: 'Буквы: A, B, C…' },
                      { value: 'numbers', label: 'Номера: 1, 2, 3…' },
                    ]}
                  />
                  <UiInput id={`bg-prefix-${stage.id}`} label="Префикс" name="prefix" maxLength={20} defaultValue="Группа" hint="«Группа A» или «S1» (префикс S, номера)" />
                  <UiInput id={`bg-capacity-${stage.id}`} label="Мест в каждой" name="capacity" type="number" min={1} max={100} defaultValue={18} required />
                  <UiInput id={`bg-start-${stage.id}`} label="Старт первой (МСК)" name="firstStartsAt" type="datetime-local" hint="Только для «Вручную»" />
                  <UiInput id={`bg-gap-${stage.id}`} label="Шаг между группами, мин" name="gapMinutes" type="number" min={0} max={720} defaultValue={0} hint="Только для «Вручную»; 0 — все в одно время" />
                </div>
              </UiActionForm>
            </div>
          </details>
          {stage.groups.some((g) => g.startsAt && g.status !== 'running' && g.status !== 'finished') && (
            <details className="rounded-2xl border border-line bg-bg/30 p-4">
              <summary className="cursor-pointer text-sm font-semibold">Сдвинуть время групп</summary>
              <div className="pt-4">
                <UiActionForm action={shiftStageGroupsAction} submitLabel="Сдвинуть" pendingText="Сдвигаем…" confirmLabel="Сдвинуть время" fieldLabels={{ minutes: 'Сдвиг' }}>
                  <input type="hidden" name="tournamentId" value={tournamentId} />
                  <input type="hidden" name="stageId" value={stage.id} />
                  <UiInput
                    id={`shift-${stage.id}`}
                    label="На сколько минут"
                    name="minutes"
                    type="number"
                    min={-1440}
                    max={1440}
                    step={5}
                    defaultValue={30}
                    hint="Плюс — позже, минус — раньше. Время игр и дедлайн подтверждений сдвинутся вместе с группой"
                    className="w-48"
                  />
                  <fieldset className="space-y-1">
                    <legend className="mb-1 text-sm font-medium">Группы</legend>
                    {stage.groups.map((g) => {
                      const locked = !g.startsAt || g.status === 'running' || g.status === 'finished';
                      return (
                        <label key={g.id} className={`flex min-h-9 items-center gap-3 text-sm ${locked ? 'opacity-50' : ''}`}>
                          <input type="checkbox" name="groupIds" value={g.id} defaultChecked={!locked} disabled={locked} className="h-4 w-4 accent-accent" />
                          <span className="font-semibold">{g.name}</span>
                          <span className="text-muted">{g.startsAt ? `${groupTimeRange(g.startsAt, stage)} МСК` : 'без времени'}</span>
                          {locked && g.startsAt && <span className="text-xs text-muted">· {groupStatusLabel[g.status]}</span>}
                        </label>
                      );
                    })}
                  </fieldset>
                </UiActionForm>
              </div>
            </details>
          )}
          <details className="rounded-2xl border border-line bg-bg/30 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Настройки стадии</summary>
            <div className="space-y-6 pt-4">
              <UiActionForm action={updateStageAction} submitLabel="Сохранить стадию" fieldLabels={STAGE_LABELS}>
                <input type="hidden" name="tournamentId" value={tournamentId} />
                <input type="hidden" name="stageId" value={stage.id} />
                <StageFields
                  idPrefix={`st-${stage.id}`}
                  defaults={{
                    name: stage.name,
                    status: stage.status,
                    isFinal: stage.isFinal,
                    mapPreset: stage.mapPreset,
                    gamesCount: stage.gamesCount,
                    gameIntervalMinutes: stage.gameIntervalMinutes,
                    gameMinutes: stage.gameMinutes,
                  }}
                  templates={templates}
                />
              </UiActionForm>
              <UiActionForm action={setStageStreamAction} submitLabel="Сохранить трансляцию" variant="ghost" className="space-y-3 border-t border-line pt-4" fieldLabels={{ url: 'Ссылка' }}>
                <input type="hidden" name="tournamentId" value={tournamentId} />
                <input type="hidden" name="stageId" value={stage.id} />
                <UiInput
                  id={`stream-${stage.id}`}
                  label="Трансляция (YouTube или Twitch)"
                  name="url"
                  defaultValue={stage.streamUrl ?? ''}
                  placeholder="https://youtube.com/live/… или https://twitch.tv/канал"
                  hint="Плеер появится вверху страницы турнира, пока стрим включён. Обычно — для финала и ивентов."
                />
                <UiCheckbox id={`stream-on-${stage.id}`} name="enabled" label="Показывать стрим на странице турнира" defaultChecked={stage.streamEnabled} />
              </UiActionForm>
              <StageCoverPicker tournamentId={tournamentId} stageId={stage.id} headers={headers} currentPath={stage.coverPath} />
              {stage.pointsSnapshotAt && (
                <div className="space-y-2 border-t border-line pt-4">
                  <p className="text-sm text-muted">Обновить снимок очков: таблицы стадии пересчитаются по текущим настройкам турнира.</p>
                  <UiActionForm action={refreshSnapshotAction} submitLabel="Обновить снимок очков" variant="ghost" confirmLabel="Пересчитать таблицы стадии">
                    <input type="hidden" name="tournamentId" value={tournamentId} />
                    <input type="hidden" name="stageId" value={stage.id} />
                  </UiActionForm>
                </div>
              )}
              <div className="space-y-2 border-t border-line pt-4">
                <p className="text-sm text-muted">Удаление стадии убирает её группы, слоты, игры и результаты. Запись останется в журнале.</p>
                <UiActionForm action={deleteStageAction} submitLabel="Удалить стадию" variant="danger" confirmLabel="Удалить навсегда">
                  <input type="hidden" name="tournamentId" value={tournamentId} />
                  <input type="hidden" name="stageId" value={stage.id} />
                </UiActionForm>
              </div>
            </div>
          </details>
        </div>
      )}
      </div>
    </section>
  );
}

/** Завтра по МСК — дата по умолчанию для мастера структуры. */
function tomorrowMsk(): string {
  return new Date(Date.now() + 3 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
}

/** Шпаргалка по шаблонам: какие игры во сколько. Свои шаблоны — на странице «Шаблоны времени». */
function ScheduleCheatSheet({ templates }: { templates: readonly ScheduleTemplate[] }) {
  return (
    <details className="group rounded-card border border-line bg-card/60 p-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">
        <span>Шаблоны времени: во сколько какие игры</span>
        <span aria-hidden className="text-muted transition-transform duration-200 group-open:rotate-180">⌄</span>
      </summary>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {templates.map((t) => (
          <div key={t.id} className="rounded-2xl border border-line bg-bg/40 p-4">
            <p className="font-semibold">{t.name}</p>
            <ol className="mt-2 space-y-1 text-sm tabular-nums">
              {templateGames(t).map((g, i) => (
                <li key={g.start} className="flex justify-between gap-3">
                  <span className="text-muted">Игра {i + 1}</span>
                  <span>
                    {g.start}–{g.end}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">
        Время — МСК. Свой шаблон (другое начало, число игр, перерыв) можно добавить в разделе{' '}
        <Link href="/panel/schedule-templates" className="text-accent-text hover:underline">
          «Шаблоны времени»
        </Link>
        .
      </p>
    </details>
  );
}

export default async function StagesPage({ params, searchParams }: { params: { id: string }; searchParams: { groupDeleted?: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/stages`);
  const { stages, access } = await loadOr404(() => listTournamentStages(user, params.id));
  const canEdit = canInTournament(toActor(user), 'stages.edit', access.context);
  const templates = canEdit ? await scheduleTemplatesForTournament(user, access.ownerId) : [];
  const [tournament, headers] = await Promise.all([getPanelTournament(user, params.id), canEdit ? listHeadersForTournament(user, params.id) : Promise.resolve([])]);
  // В мастере расписание обязательно: без пункта «вручную»
  const wizardOptions = scheduleOptions(templates, { withPairs: true }).filter((o) => o.value !== '');

  return (
    <div className="space-y-6">
      <StructureDatalists />
      {searchParams.groupDeleted && (
        <p role="status" className="rounded-card border border-ok/30 bg-ok/10 p-4 text-sm text-ok">
          Группа удалена.
        </p>
      )}
      {stages.length === 0 && canEdit && (
        <UiCard as="section" className="space-y-5 p-6">
          <div className="space-y-1">
            <h2 className="text-xl font-black tracking-tight">Структура турнира</h2>
            <p className="text-sm text-muted">
              Выберите формат — стадии, группы со временем игр и правила проходки создадутся за один раз. Всё можно поправить потом.
            </p>
          </div>
          <UiActionForm action={createStructureAction} submitLabel="Создать структуру" pendingText="Создаём стадии и группы…">
            <StructureWizard tournamentId={params.id} scheduleOptions={wizardOptions} defaultDate={tomorrowMsk()} />
          </UiActionForm>
        </UiCard>
      )}
      {stages.length === 0 && !canEdit ? (
        <p className="rounded-card border border-dashed border-line p-6 text-sm text-muted">Организатор ещё не добавил стадии.</p>
      ) : (
        stages.map((s, i) => (
          <StageCard
            key={s.id}
            stage={s}
            tournamentId={params.id}
            canEdit={canEdit}
            isFirst={i === 0}
            isLast={i === stages.length - 1}
            templates={templates}
            fallbackCover={tournament.bannerUrl}
            headers={headers}
          />
        ))
      )}
      {canEdit && <ScheduleCheatSheet templates={templates} />}
      {canEdit && stages.length > 0 && (
        <details className="rounded-card border border-line bg-card p-6">
          <summary className="cursor-pointer text-lg font-bold">Добавить несколько стадий по формату</summary>
          <div className="pt-5">
            <UiActionForm action={createStructureAction} submitLabel="Добавить стадии" pendingText="Создаём стадии и группы…">
              <StructureWizard tournamentId={params.id} scheduleOptions={wizardOptions} defaultDate={tomorrowMsk()} />
            </UiActionForm>
          </div>
        </details>
      )}
      {canEdit && (
        <UiCard as="section" className="space-y-4 p-6">
          <h2 className="text-lg font-bold">{stages.length === 0 ? 'Или одна стадия вручную' : 'Новая стадия'}</h2>
          <UiActionForm action={createStageAction} submitLabel="Добавить стадию" pendingText="Добавляем…" resetOnSuccess fieldLabels={STAGE_LABELS}>
            <input type="hidden" name="tournamentId" value={params.id} />
            <StageFields idPrefix="new-stage" templates={templates} />
          </UiActionForm>
        </UiCard>
      )}
    </div>
  );
}
