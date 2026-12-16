import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { getTournamentPoints, listTemplatesFor } from '@/features/points/points.service';
import { applyTemplateAction, updateTournamentPointsAction } from '@/features/points/points.actions';
import { listTournamentStages } from '@/features/stages/stages.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { canInTournament } from '@/features/roles/permissions.policy';
import { describePlacementPoints, describeTiebreakOrder, TIEBREAK_CRITERIA, TIEBREAK_LABELS } from '@/features/results/points.config';
import { formatDateTime, formatPoints } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function TournamentPointsPage({ params }: { params: { id: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/points`);
  const { points, access, stages } = await loadOr404(async () => ({
    points: await getTournamentPoints(user, params.id),
    access: await requireTournamentAccess(user, params.id, 'tournament.view'),
    stages: (await listTournamentStages(user, params.id)).stages,
  }));
  const canEdit = canInTournament(toActor(user), 'tournament.edit', access.context);
  const templates = canEdit ? await listTemplatesFor(user) : [];
  const { config } = points;
  const tbOptions = [{ value: '', label: '— не использовать —' }, ...TIEBREAK_CRITERIA.map((c) => ({ value: c, label: TIEBREAK_LABELS[c] }))];

  return (
    <div className="space-y-6">
      <UiCard as="section" className="space-y-3 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">Текущие очки турнира</h2>
          <UiBadge tone="hi">{points.sourceLabel}</UiBadge>
        </div>
        <p className="text-sm">{describePlacementPoints(config.placementPoints)}</p>
        <p className="text-sm">
          Килл = {formatPoints(config.killPoints)} очк. · максимум киллов команды за игру: {points.maxTeamKills}
        </p>
        <p className="text-sm text-muted">Тай-брейки: {describeTiebreakOrder(config.tiebreakOrder)}</p>
      </UiCard>

      <UiCard as="section" className="space-y-3 p-6">
        <h2 className="text-lg font-bold">Снимки по стадиям</h2>
        <p className="text-sm text-muted">
          Когда стадия переходит в статус «Идёт», текущие очки копируются в неё. Последующие изменения шаблона или настроек турнира её результаты не пересчитывают.
        </p>
        {stages.length === 0 ? (
          <p className="text-sm text-muted">Стадий пока нет.</p>
        ) : (
          <ul className="divide-y divide-line/60">
            {stages.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="font-semibold">{s.name}</span>
                <span className={s.pointsSnapshotAt ? 'text-ok' : 'text-muted'}>
                  {s.pointsSnapshotAt ? `Снимок от ${formatDateTime(s.pointsSnapshotAt)}` : 'Без снимка — считается по текущим настройкам'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link href={`/panel/tournaments/${params.id}/stages`} className="text-sm text-accent-text hover:underline">
          Обновить снимок можно в настройках стадии →
        </Link>
      </UiCard>

      {canEdit && templates.length > 0 && (
        <UiCard as="section" className="space-y-4 p-6">
          <h2 className="text-lg font-bold">Выбрать шаблон</h2>
          <UiActionForm action={applyTemplateAction} submitLabel="Применить шаблон" variant="ghost">
            <input type="hidden" name="tournamentId" value={params.id} />
            <UiSelect
              label="Шаблон"
              name="templateId"
              defaultValue={points.templateId ?? templates[0]?.id}
              options={templates.map((t) => ({
                value: t.id,
                label: `${t.isGlobal ? '★ ' : ''}${t.name}: ${t.placementPoints.slice(0, 6).join('/')}${t.placementPoints.length > 6 ? '/…' : ''}, килл ${formatPoints(t.killPoints)}`,
              }))}
              hint="Значения копируются в турнир: поздние правки шаблона его не затронут"
            />
          </UiActionForm>
          <Link href="/panel/points" className="text-sm text-accent-text hover:underline">
            Мои шаблоны очков →
          </Link>
        </UiCard>
      )}

      {canEdit ? (
        <UiCard as="section" className="space-y-4 p-6">
          <h2 className="text-lg font-bold">Настроить вручную</h2>
          <UiActionForm
            action={updateTournamentPointsAction}
            submitLabel="Сохранить очки турнира"
            fieldLabels={{ placementPoints: 'Очки за места', killPoints: 'Очки за килл', maxTeamKills: 'Максимум киллов', tb1: 'Тай-брейки' }}
          >
            <input type="hidden" name="tournamentId" value={params.id} />
            <UiInput
              label="Очки за места (с 1-го)"
              name="placementPoints"
              required
              defaultValue={config.placementPoints.join(', ')}
              hint="Через запятую: «10, 6, 5, 4, 3, 2, 1, 1, 1». Места дальше списка дают 0"
            />
            <div className="grid gap-4 md:grid-cols-2">
              <UiInput label="Очки за килл" name="killPoints" type="number" step="0.01" min={0} max={100} required defaultValue={config.killPoints} />
              <UiInput
                label="Максимум киллов команды за игру"
                name="maxTeamKills"
                type="number"
                min={1}
                max={99}
                required
                defaultValue={points.maxTeamKills}
                hint="Защита от опечаток при вводе"
              />
            </div>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">Порядок тай-брейков</legend>
              <p className="text-xs text-muted">Первым всегда TOTAL. Если команды равны по всем критериям, а «решение судьи» не выбрано — в таблице будет отметка ничьей.</p>
              <div className="grid gap-3 md:grid-cols-3">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <UiSelect
                    key={i}
                    id={`tb${i + 1}`}
                    label={`${i + 1}.`}
                    name={`tb${i + 1}`}
                    defaultValue={config.tiebreakOrder[i] ?? ''}
                    options={i === 0 ? [{ value: 'total', label: TIEBREAK_LABELS.total }] : tbOptions}
                  />
                ))}
              </div>
            </fieldset>
          </UiActionForm>
        </UiCard>
      ) : (
        <p className="text-sm text-muted">Очки и тай-брейки настраивает организатор турнира.</p>
      )}
    </div>
  );
}
