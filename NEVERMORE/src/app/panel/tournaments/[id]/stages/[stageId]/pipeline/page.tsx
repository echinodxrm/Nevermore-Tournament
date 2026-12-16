import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge, type UiBadgeTone } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { loadOr404, requirePageUser } from '@/features/auth/auth.guards';
import { getPipeline, tournamentTeamsForPicker, type QualStatus } from '@/features/pipeline/pipeline.service';
import {
  addQualificationAction,
  computeAction,
  removeQualificationAction,
  resendInvitesAction,
  rollbackAction,
  saveRuleAction,
  saveWindowAction,
  withdrawQualificationAction,
} from '@/features/pipeline/pipeline.actions';
import { formatDateTime, formatGroupStart, toMskInputValue } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

const STATUS: Record<QualStatus, { label: string; tone: UiBadgeTone }> = {
  admitted: { label: 'Допущена', tone: 'hi' },
  registered: { label: 'Зарегистрирована', tone: 'ok' },
  declined: { label: 'Отказалась', tone: 'muted' },
  no_show: { label: 'Не явилась', tone: 'danger' },
  replaced: { label: 'Заменена', tone: 'muted' },
  reserve: { label: 'Резерв', tone: 'warn' },
};

const ACTIONS: Record<string, string> = {
  computed: 'Рассчитан список допущенных',
  manual_added: 'Добавлена вручную',
  removed: 'Убрана из списка',
  registered: 'Зарегистрировалась',
  group_changed: 'Сменила группу',
  declined: 'Отказалась',
  expired: 'Дедлайн: не явились',
  reserve_promoted: 'Место предложено резерву',
  window_set: 'Окно регистрации',
  rolled_back: 'Откат',
};
const REVERSIBLE = new Set(['computed', 'manual_added', 'removed', 'registered', 'reserve_promoted']);

export default async function PipelinePage({ params }: { params: { id: string; stageId: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/stages/${params.stageId}/pipeline`);
  const [p, teams] = await loadOr404(() => Promise.all([getPipeline(user, params.id, params.stageId), tournamentTeamsForPicker(params.id)]));
  const hidden = (
    <>
      <input type="hidden" name="tournamentId" value={params.id} />
      <input type="hidden" name="stageId" value={params.stageId} />
    </>
  );
  const counts = p.qualifications.reduce<Record<string, number>>((acc, q) => ({ ...acc, [q.status]: (acc[q.status] ?? 0) + 1 }), {});
  const now = Date.now();
  const windowState = !p.window
    ? 'Окно не задано'
    : now < new Date(p.window.opensAt).getTime()
      ? `Откроется ${formatGroupStart(p.window.opensAt)}`
      : now < new Date(p.window.closesAt).getTime()
        ? `Открыто до ${formatGroupStart(p.window.closesAt)}`
        : `Закрыто ${formatGroupStart(p.window.closesAt)}`;
  const listed = new Set(p.qualifications.map((q) => q.teamId));

  return (
    <div className="space-y-6">
      <Link href={`/panel/tournaments/${params.id}/stages`} className="text-sm text-muted hover:text-white">
        ← Стадии и группы
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-muted">Проходка и регистрация</div>
          <h2 className="text-3xl font-black tracking-tight">{p.stage.name}</h2>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <UiBadge tone="ok">Зарегистрировано {counts.registered ?? 0}</UiBadge>
          <UiBadge tone="hi">Ждём {counts.admitted ?? 0}</UiBadge>
          <UiBadge tone="warn">Резерв {counts.reserve ?? 0}</UiBadge>
          <UiBadge tone="muted">{windowState}</UiBadge>
        </div>
      </div>

      {p.groups.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {p.groups.map((g) => (
            <UiCard key={g.id} className="space-y-1 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">{g.name}</span>
                <span className={`tabular-nums text-sm ${g.filled >= g.capacity ? 'text-ok' : 'text-muted'}`}>
                  {g.filled}/{g.capacity}
                </span>
              </div>
              <div className="text-xs text-muted">{formatGroupStart(g.startsAt)}</div>
            </UiCard>
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <UiCard as="section" className="space-y-3 p-5">
          <h3 className="font-bold">1. Кто проходит</h3>
          {p.canEdit ? (
            <UiActionForm action={saveRuleAction} submitLabel="Сохранить правило" fieldLabels={{ count: 'Проходят', reserveCount: 'Резерв' }}>
              {hidden}
              <UiSelect
                id="rule-source"
                label="Из стадии"
                name="sourceStageId"
                defaultValue={p.rule?.sourceStageId ?? ''}
                options={[{ value: '', label: '— только вручную —' }, ...p.stages.map((s) => ({ value: s.id, label: s.name }))]}
              />
              <UiSelect
                id="rule-mode"
                label="Принцип"
                name="mode"
                defaultValue={p.rule?.mode ?? 'top_per_group'}
                options={[
                  { value: 'top_per_group', label: 'Топ-N из каждой группы' },
                  { value: 'top_overall', label: 'Топ-N общей таблицы стадии' },
                  { value: 'manual', label: 'Ручной выбор организатором' },
                ]}
              />
              <div className="grid grid-cols-3 gap-3">
                <UiInput id="rule-count" label="Проходят (N)" name="count" type="number" min={1} max={200} defaultValue={p.rule?.count ?? 4} />
                <UiInput id="rule-res" label="Резерв" name="reserveCount" type="number" min={0} max={50} defaultValue={p.rule?.reserveCount ?? 4} />
                <UiInput id="rule-win" label="Ответ резерва, мин" name="reserveWindowMinutes" type="number" min={10} max={1440} defaultValue={p.rule?.reserveWindowMinutes ?? 60} />
              </div>
              <UiCheckbox id="rule-proof" name="requireProof" label="Нужен засчитанный пруф" hint="Без состава /proof капитан не сможет занять слот" defaultChecked={p.rule?.requireProof ?? false} />
            </UiActionForm>
          ) : (
            <p className="text-sm text-muted">Правило задаёт организатор.</p>
          )}
          {p.canEdit && p.rule && p.rule.mode !== 'manual' && (
            <UiActionForm action={computeAction} submitLabel="Рассчитать допущенных по таблицам" variant="ghost">
              {hidden}
              <p className="text-xs text-muted">Берутся таблицы групп стадии-источника по всем сохранённым играм. Уже добавленные команды не трогаются; расчёт откатывается в журнале одной кнопкой.</p>
            </UiActionForm>
          )}
        </UiCard>

        <UiCard as="section" className="space-y-3 p-5">
          <h3 className="font-bold">2. Окно регистрации</h3>
          {p.canEdit ? (
            <>
              <UiActionForm action={saveWindowAction} submitLabel={p.window ? 'Сохранить / продлить' : 'Задать окно'} fieldLabels={{ opensAt: 'Открытие', closesAt: 'Дедлайн' }}>
                {hidden}
                <div className="grid gap-3 sm:grid-cols-2">
                  <UiInput id="win-open" label="Открытие (МСК)" name="opensAt" type="datetime-local" defaultValue={toMskInputValue(p.window?.opensAt ?? null)} />
                  <UiInput id="win-close" label="Дедлайн (МСК)" name="closesAt" type="datetime-local" defaultValue={toMskInputValue(p.window?.closesAt ?? null)} />
                </div>
                <p className="text-xs text-muted">
                  В момент открытия бот пишет капитанам допущенных команд в личку с кнопками групп и живой занятостью. После дедлайна не ответившие — «не явилась», их места по очереди предлагаются резерву (у каждого — свой срок ответа).
                </p>
              </UiActionForm>
              {p.window && (
                <UiActionForm action={resendInvitesAction} submitLabel="Разослать приглашения повторно" variant="ghost">
                  {hidden}
                </UiActionForm>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">{windowState}</p>
          )}
        </UiCard>
      </div>

      <UiCard as="section" className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">3. Допущенные и резерв · {p.qualifications.length}</h3>
        </div>
        {p.qualifications.length === 0 ? (
          <StateEmpty title="Список пуст" hint="Рассчитайте по таблицам или добавьте команды вручную." />
        ) : (
          <ul className="divide-y divide-line/60">
            {p.qualifications.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <span className="w-8 text-right tabular-nums text-muted">{q.reserveOrder !== null && q.status === 'reserve' ? `R${q.reserveOrder}` : (q.sourcePlace ?? '·')}</span>
                <span className="font-semibold">
                  <span className="text-hi">[{q.teamTag}]</span> {q.teamName}
                </span>
                <UiBadge tone={STATUS[q.status].tone}>{STATUS[q.status].label}</UiBadge>
                {q.groupName && <UiBadge tone="ok">{q.groupName}</UiBadge>}
                {q.sourceGroup && <span className="text-xs text-muted">из {q.sourceGroup}</span>}
                {q.origin === 'manual' && <span className="text-xs text-muted">вручную</span>}
                {!q.hasCaptainTg && (q.status === 'admitted' || q.status === 'reserve') && <UiBadge tone="danger">у капитана нет Telegram ID</UiBadge>}
                {q.respondBy && q.status === 'admitted' && <span className="text-xs text-warn">ответ до {formatDateTime(q.respondBy)}</span>}
                {q.invitedAt && q.status === 'admitted' && <span className="text-xs text-muted">приглашение {formatDateTime(q.invitedAt)}</span>}
                {p.canEdit && (
                  <span className="ml-auto flex gap-1">
                    {(q.status === 'registered' || q.status === 'admitted') && (
                      <UiActionForm action={withdrawQualificationAction} submitLabel="Снять" variant="subtle" confirmLabel="Снять, место — резерву" className="flex">
                        {hidden}
                        <input type="hidden" name="qualificationId" value={q.id} />
                      </UiActionForm>
                    )}
                    {q.status !== 'registered' && (
                      <UiActionForm action={removeQualificationAction} submitLabel="Убрать" variant="subtle" confirmLabel="Убрать из списка" className="flex">
                        {hidden}
                        <input type="hidden" name="qualificationId" value={q.id} />
                      </UiActionForm>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {p.canEdit && (
          <UiActionForm action={addQualificationAction} submitLabel="Добавить" variant="ghost" className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
            {hidden}
            <div className="min-w-[14rem] flex-1">
              <UiSelect
                id="add-team"
                label="Команда турнира"
                name="teamId"
                options={teams.filter((t) => !listed.has(t.id)).map((t) => ({ value: t.id, label: `[${t.tag}] ${t.name}` }))}
              />
            </div>
            <UiCheckbox id="add-reserve" name="asReserve" label="В резерв" />
          </UiActionForm>
        )}
        <p className="text-xs text-muted">Пригласить команду вне списка (wildcard) можно и сразу в слот: страница группы → «Вписать».</p>
      </UiCard>

      <UiCard as="section" className="space-y-3 p-5">
        <h3 className="font-bold">Журнал проходки</h3>
        {p.log.length === 0 ? (
          <p className="text-sm text-muted">Пока пусто.</p>
        ) : (
          <ul className="divide-y divide-line/60 text-sm">
            {p.log.map((l) => (
              <li key={l.id} className={`flex flex-wrap items-center gap-2 py-2 ${l.rolledBack ? 'opacity-50' : ''}`}>
                <span className="tabular-nums text-xs text-muted">{formatDateTime(l.createdAt)}</span>
                <span className="font-medium">{ACTIONS[l.action] ?? l.action}</span>
                {l.teamName && <span>{l.teamName}</span>}
                {l.action === 'computed' && typeof l.details.count === 'number' && <span className="text-muted">команд: {l.details.count}</span>}
                {l.action === 'expired' && typeof l.details.count === 'number' && <span className="text-muted">{l.details.count}</span>}
                {l.viaBot && <UiBadge tone="muted">бот</UiBadge>}
                {l.rolledBack && <UiBadge tone="muted">откачено</UiBadge>}
                {p.canEdit && !l.rolledBack && REVERSIBLE.has(l.action) && (
                  <UiActionForm action={rollbackAction} submitLabel="Откатить" variant="subtle" confirmLabel="Откатить" className="ml-auto flex">
                    {hidden}
                    <input type="hidden" name="logId" value={l.id} />
                  </UiActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </UiCard>
    </div>
  );
}
