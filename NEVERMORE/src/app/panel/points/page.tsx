import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { requirePagePermission, toActor } from '@/features/auth/auth.guards';
import { listTemplatesFor } from '@/features/points/points.service';
import { createTemplateAction, deleteTemplateAction, updateTemplateAction } from '@/features/points/points.actions';
import { can } from '@/features/roles/permissions.policy';
import { describePlacementPoints } from '@/features/results/points.config';
import { formatPoints } from '@/lib/helpers.format';
import type { PointsTemplate } from '@/features/points/points.service';

export const dynamic = 'force-dynamic';

const LABELS = { name: 'Название', placementPoints: 'Очки за места', killPoints: 'Очки за килл' };

function TemplateFields({ t, idPrefix }: { t?: PointsTemplate; idPrefix: string }) {
  return (
    <>
      <UiInput id={`${idPrefix}-name`} label="Название" name="name" required maxLength={60} defaultValue={t?.name} placeholder="Финалы 2026" />
      <div className="grid gap-4 md:grid-cols-[1fr_160px]">
        <UiInput
          id={`${idPrefix}-pp`}
          label="Очки за места"
          name="placementPoints"
          required
          defaultValue={t ? t.placementPoints.join(', ') : '10, 6, 5, 4, 3, 2, 1, 1, 1'}
          hint="Через запятую, с 1-го места"
        />
        <UiInput id={`${idPrefix}-kp`} label="Очки за килл" name="killPoints" type="number" step="0.01" min={0} max={100} required defaultValue={t?.killPoints ?? 1} />
      </div>
    </>
  );
}

export default async function PointsTemplatesPage() {
  const user = await requirePagePermission('tournament.create', '/panel/points');
  const templates = await listTemplatesFor(user);
  const canGlobal = can(toActor(user), 'points_template.global.manage');

  return (
    <div className="space-y-6">
      <UiPageHeader
        title="Шаблоны очков"
        hint="Шаблон — готовая шкала очков. В турнир значения копируются, поэтому правка шаблона не меняет уже настроенные турниры и стартовавшие стадии."
      />
      {templates.map((t) => {
        const editable = t.isGlobal ? canGlobal : t.ownerId === user.id;
        return (
          <UiCard key={t.id} as="section" className="space-y-3 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold">{t.name}</h2>
              {t.isGlobal && <UiBadge tone="accent">Глобальный по умолчанию</UiBadge>}
            </div>
            <p className="text-sm">{describePlacementPoints(t.placementPoints)}</p>
            <p className="text-sm text-muted">Килл = {formatPoints(t.killPoints)}</p>
            {t.isGlobal && !canGlobal && <p className="text-xs text-muted">Глобальный шаблон меняет владелец платформы (вход по паролю в браузере).</p>}
            {editable && (
              <details className="rounded-2xl border border-line bg-bg/30 p-4">
                <summary className="cursor-pointer text-sm font-semibold">Изменить</summary>
                <div className="space-y-4 pt-4">
                  <UiActionForm action={updateTemplateAction} submitLabel="Сохранить шаблон" fieldLabels={LABELS}>
                    <input type="hidden" name="templateId" value={t.id} />
                    <TemplateFields t={t} idPrefix={`tpl-${t.id}`} />
                  </UiActionForm>
                  {!t.isGlobal && (
                    <UiActionForm action={deleteTemplateAction} submitLabel="Удалить шаблон" variant="danger" confirmLabel="Удалить">
                      <input type="hidden" name="templateId" value={t.id} />
                    </UiActionForm>
                  )}
                </div>
              </details>
            )}
          </UiCard>
        );
      })}
      <UiCard as="section" className="space-y-4 p-6">
        <h2 className="text-lg font-bold">Новый шаблон</h2>
        <UiActionForm action={createTemplateAction} submitLabel="Создать шаблон" resetOnSuccess fieldLabels={LABELS}>
          <TemplateFields idPrefix="tpl-new" />
        </UiActionForm>
      </UiCard>
    </div>
  );
}
