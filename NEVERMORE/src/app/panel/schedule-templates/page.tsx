import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listOwnScheduleTemplates } from '@/features/stages/schedule-templates.service';
import {
  createScheduleTemplateAction,
  deleteScheduleTemplateAction,
  updateScheduleTemplateAction,
} from '@/features/stages/schedule-templates.actions';
import { BUILT_IN_SCHEDULES, templateGames, templateSummary, type ScheduleTemplate } from '@/features/stages/schedule-templates';

export const dynamic = 'force-dynamic';

const LABELS = { name: 'Название', startTime: 'Начало', gamesCount: 'Игр', gameMinutes: 'Длительность', breakMinutes: 'Перерыв' };

function Fields({ t, idPrefix }: { t?: ScheduleTemplate; idPrefix: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <UiInput id={`${idPrefix}-name`} label="Название" name="name" required maxLength={40} defaultValue={t?.name} placeholder="Полуфинал · день" className="lg:col-span-2" />
      <UiInput id={`${idPrefix}-start`} label="Начало (МСК)" name="startTime" type="time" required defaultValue={t?.startTime ?? '18:00'} />
      <UiInput id={`${idPrefix}-games`} label="Игр" name="gamesCount" type="number" min={1} max={30} required defaultValue={t?.gamesCount ?? 4} />
      <div className="grid grid-cols-2 gap-3">
        <UiInput id={`${idPrefix}-len`} label="Игра, мин" name="gameMinutes" type="number" min={5} max={240} required defaultValue={t?.gameMinutes ?? 30} />
        <UiInput id={`${idPrefix}-break`} label="Перерыв" name="breakMinutes" type="number" min={0} max={120} required defaultValue={t?.breakMinutes ?? 10} />
      </div>
    </div>
  );
}

/** Строка времени игр: 18:00 → 18:40 → … Визуально — дорожка, как сетка эфира. */
function Timeline({ t }: { t: ScheduleTemplate }) {
  const games = templateGames(t);
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label={`Игры: ${games.map((g) => `${g.start}–${g.end}`).join(', ')}`}>
      {games.map((g, i) => (
        <li key={`${g.start}-${i}`} className="rounded-xl border border-line bg-bg/50 px-2.5 py-1.5 text-xs tabular-nums">
          <span className="mr-1.5 text-muted">{i + 1}</span>
          {g.start}–{g.end}
        </li>
      ))}
    </ol>
  );
}

export default async function ScheduleTemplatesPage() {
  const user = await requirePagePermission('tournament.create', '/panel/schedule-templates');
  const own = await listOwnScheduleTemplates(user);

  return (
    <div className="space-y-6">
      <UiPageHeader
        title="Шаблоны времени"
        hint="Шаблон задаёт начало группы, число игр, длительность и перерыв. Выбирается при создании групп: старт ставится сам, игры расписываются по времени. Время — МСК."
      />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-muted">Встроенные</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {BUILT_IN_SCHEDULES.map((t) => (
            <UiCard key={t.id} className="space-y-3 p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-bold">{t.name}</h3>
                <span className="text-xs tabular-nums text-muted">{templateSummary(t)}</span>
              </div>
              <Timeline t={t} />
            </UiCard>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-muted">Свои</h2>
        {own.length === 0 && (
          <p className="rounded-card border border-dashed border-line p-5 text-sm text-muted">
            Своих шаблонов нет. Добавьте, если у ваших турниров другое время: например, дневной полуфинал в 15:00 или 6 игр в финале.
          </p>
        )}
        {own.map((t) => (
          <UiCard key={t.id} as="article" className="space-y-3 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-bold">{t.name}</h3>
              <UiBadge>{templateSummary(t)}</UiBadge>
            </div>
            <Timeline t={t} />
            <details className="rounded-2xl border border-line bg-bg/30 p-4">
              <summary className="cursor-pointer text-sm font-semibold">Изменить</summary>
              <div className="space-y-4 pt-4">
                <UiActionForm action={updateScheduleTemplateAction} submitLabel="Сохранить шаблон" fieldLabels={LABELS}>
                  <input type="hidden" name="templateId" value={t.id} />
                  <Fields t={t} idPrefix={`st-${t.id}`} />
                </UiActionForm>
                <UiActionForm action={deleteScheduleTemplateAction} submitLabel="Удалить шаблон" variant="danger" confirmLabel="Удалить">
                  <input type="hidden" name="templateId" value={t.id} />
                </UiActionForm>
              </div>
            </details>
          </UiCard>
        ))}
      </section>

      <UiCard as="section" className="space-y-4 p-6">
        <h2 className="text-lg font-bold">Новый шаблон</h2>
        <UiActionForm action={createScheduleTemplateAction} submitLabel="Создать шаблон" resetOnSuccess fieldLabels={LABELS}>
          <Fields idPrefix="new-schedule" />
        </UiActionForm>
      </UiCard>
    </div>
  );
}
