import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { groupStatusLabel, stageStatusLabel, toMskInputValue } from '@/lib/helpers.format';
import { GROUP_STATUSES, MAP_PRESETS, STAGE_NAME_PRESETS, STAGE_STATUSES } from '@/features/stages/stages.types';
import { BUILT_IN_PAIRS, templateSummary, type ScheduleTemplate } from '@/features/stages/schedule-templates';

/** Варианты поля «Шаблон времени»: пустое значение — время вручную. */
export function scheduleOptions(templates: readonly ScheduleTemplate[], { withPairs = false, emptyLabel = 'Без шаблона — вручную' } = {}) {
  const ids = new Set(templates.map((t) => t.id));
  return [
    { value: '', label: emptyLabel },
    ...(withPairs
      ? BUILT_IN_PAIRS.filter((p) => p.templates.every((id) => ids.has(id))).map((p) => ({ value: `pair:${p.id}`, label: p.name }))
      : []),
    ...templates.map((t) => ({ value: `tpl:${t.id}`, label: `${t.name} — ${templateSummary(t)}` })),
  ];
}

/** Поля стадии (создание и изменение). Подсказки названий — datalist, можно ввести своё. */
export function StageFields({
  idPrefix,
  defaults,
  templates,
}: {
  idPrefix: string;
  defaults?: { name: string; status: string; isFinal: boolean; mapPreset: string | null; gamesCount: number; gameIntervalMinutes: number; gameMinutes: number | null };
  templates: readonly ScheduleTemplate[];
}) {
  return (
    <>
      <UiSelect
        id={`${idPrefix}-schedule`}
        label="Шаблон времени"
        name="scheduleChoice"
        defaultValue=""
        options={scheduleOptions(templates, { emptyLabel: 'Не менять — поля ниже' })}
        hint="Шаблон заполнит число игр, длительность и интервал. Время групп задаётся при их создании"
      />
      <div className="grid gap-4 md:grid-cols-2">
        <UiInput id={`${idPrefix}-name`} label="Название" name="name" required maxLength={40} list="nm-stage-presets" defaultValue={defaults?.name} placeholder="QUALIFICATIONS" />
        <UiSelect
          id={`${idPrefix}-status`}
          label="Статус"
          name="status"
          defaultValue={defaults?.status ?? 'registration'}
          options={STAGE_STATUSES.map((s) => ({ value: s, label: stageStatusLabel[s] }))}
          hint="При переводе в «Идёт» очки турнира фиксируются снимком"
        />
        <UiInput id={`${idPrefix}-games`} label="Игр в каждой группе" name="gamesCount" type="number" min={1} max={30} required defaultValue={defaults?.gamesCount ?? 4} />
        <UiInput
          id={`${idPrefix}-interval`}
          label="Интервал между играми, мин"
          name="gameIntervalMinutes"
          type="number"
          min={5}
          max={240}
          required
          defaultValue={defaults?.gameIntervalMinutes ?? 40}
          hint="От старта игры до старта следующей: игра + перерыв"
        />
        <UiInput
          id={`${idPrefix}-duration`}
          label="Длительность игры, мин"
          name="gameMinutes"
          type="number"
          min={5}
          max={240}
          defaultValue={defaults ? (defaults.gameMinutes ?? '') : 30}
          hint="Для расписания «18:00–18:30». Пусто — только время старта"
        />
      </div>
      <UiInput
        id={`${idPrefix}-maps`}
        label="Карты / режим"
        name="mapPreset"
        maxLength={200}
        defaultValue={defaults?.mapPreset ?? ''}
        placeholder={MAP_PRESETS.slice(0, 3).join(', ')}
        hint="Через запятую — по порядку игр (по кругу). Можно оставить пустым"
      />
      <UiCheckbox id={`${idPrefix}-final`} label="Финальная стадия" name="isFinal" defaultChecked={defaults?.isFinal} hint="Идёт в рейтинг финалов" />
    </>
  );
}

/** Время группы по шаблону: шаблон + дата. Заменяет поле «Старт», если выбран. */
export function GroupScheduleFields({ idPrefix, templates }: { idPrefix: string; templates: readonly ScheduleTemplate[] }) {
  return (
    <div className="grid gap-4 rounded-2xl border border-accent/25 bg-accent/[0.04] p-4 md:grid-cols-[2fr_1fr]">
      <UiSelect
        id={`${idPrefix}-schedule`}
        label="Шаблон времени"
        name="scheduleChoice"
        defaultValue=""
        options={scheduleOptions(templates)}
        hint="С шаблоном старт = дата + время шаблона, поле «Старт» ниже не нужно"
      />
      <UiInput id={`${idPrefix}-date`} label="Дата (МСК)" name="startDate" type="date" />
    </div>
  );
}

/** Поля группы. Вместимость — ориентир: организатор может вписать больше (перевес с предупреждением). */
export function GroupFields({
  idPrefix,
  defaults,
  withStatus = false,
}: {
  idPrefix: string;
  defaults?: { name: string; capacity: number; startsAt: string | null; mapName: string | null; confirmDeadline: string | null; status: string };
  withStatus?: boolean;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <UiInput id={`${idPrefix}-name`} label="Название" name="name" required maxLength={40} defaultValue={defaults?.name} placeholder="Группа A" />
      <UiInput
        id={`${idPrefix}-capacity`}
        label="Мест в группе"
        name="capacity"
        type="number"
        min={1}
        max={100}
        required
        defaultValue={defaults?.capacity ?? 18}
        hint="Ориентир: вручную можно вписать сверх лимита"
      />
      <UiInput id={`${idPrefix}-starts`} label="Старт (МСК)" name="startsAt" type="datetime-local" defaultValue={toMskInputValue(defaults?.startsAt ?? null)} />
      <UiInput id={`${idPrefix}-map`} label="Карта группы" name="mapName" maxLength={40} list="nm-map-presets" defaultValue={defaults?.mapName ?? ''} hint="Если у стадии нет списка карт" />
      <UiInput
        id={`${idPrefix}-deadline`}
        label="Дедлайн подтверждений (МСК)"
        name="confirmDeadline"
        type="datetime-local"
        defaultValue={toMskInputValue(defaults?.confirmDeadline ?? null)}
        hint="Пусто — без дедлайна"
      />
      {withStatus && (
        <UiSelect
          id={`${idPrefix}-status`}
          label="Статус"
          name="status"
          defaultValue={defaults?.status ?? 'draft'}
          options={GROUP_STATUSES.map((s) => ({ value: s, label: groupStatusLabel[s] }))}
        />
      )}
    </div>
  );
}

/** Подсказки для полей названий стадий и карт — один раз на странице (уникальные id). */
export function StructureDatalists() {
  return (
    <>
      <datalist id="nm-stage-presets">
        {STAGE_NAME_PRESETS.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="nm-map-presets">
        {MAP_PRESETS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
    </>
  );
}
