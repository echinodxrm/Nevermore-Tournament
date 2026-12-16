'use client';

import Link from 'next/link';
import { useState } from 'react';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { UiBadge } from '@/components/ui/UiBadge';
import { uiButtonClass } from '@/components/ui/UiButton';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { TeamPicker, type PickerTarget } from '@/components/panel/slots/TeamPicker';
import { moveSlotAction, releaseSlotAction, setSlotConfirmedAction, setSlotVipAction } from '@/features/slots/slots.actions';
import { uploadTeamLogoAction } from '@/features/teams/teams.actions';
import { addQualificationAction, removeQualificationAction } from '@/features/pipeline/pipeline.actions';
import { slotNumberLabel, slotSourceLabel } from '@/lib/helpers.format';
import type { BoardSlot } from '@/features/slots/slots.service';
import type { PanelGroupSummary } from '@/features/stages/stages.types';

type Filter = 'all' | 'waiting' | 'problems';
type Row = { kind: 'team'; slot: BoardSlot & { team: NonNullable<BoardSlot['team']> } } | { kind: 'free'; slotNumber: number };

function problemsOf(slot: BoardSlot): string[] {
  if (!slot.team) return [];
  const out: string[] = [];
  if (slot.overCapacity) out.push('сверх вместимости');
  if (!slot.team.logoUrl) out.push('нет логотипа');
  if (!slot.team.hasCaptain) out.push('нет капитана');
  return out;
}

function Hidden({ tournamentId, groupId, slotId }: { tournamentId: string; groupId: string; slotId: string }) {
  return (
    <>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="slotId" value={slotId} />
    </>
  );
}

export function SlotBoard({
  tournamentId,
  groupId,
  capacity,
  slots,
  siblings,
  canEdit,
  canCreateTeams,
  nextStage = null,
  canAdvance = false,
}: {
  tournamentId: string;
  groupId: string;
  capacity: number;
  slots: BoardSlot[];
  siblings: PanelGroupSummary[];
  canEdit: boolean;
  canCreateTeams: boolean;
  nextStage?: { id: string; name: string } | null;
  canAdvance?: boolean;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const occupied = slots.filter((s): s is BoardSlot & { team: NonNullable<BoardSlot['team']> } => s.team !== null);
  const filled = occupied.length;
  // Свободные номера до вместимости + занятые (включая перевес сверх вместимости)
  const byNumber = new Map(occupied.map((s) => [s.slotNumber, s]));
  const maxNumber = Math.max(capacity, ...occupied.map((s) => s.slotNumber));
  const rows: Row[] = [];
  for (let n = 1; n <= maxNumber; n += 1) {
    const slot = byNumber.get(n);
    if (slot) rows.push({ kind: 'team', slot });
    else if (n <= capacity) rows.push({ kind: 'free', slotNumber: n });
  }

  const waiting = occupied.filter((s) => s.confirmedAt === null);
  const problems = occupied.filter((s) => problemsOf(s).length > 0);
  const visible = rows.filter((r) => {
    if (filter === 'all') return true;
    if (r.kind === 'free') return false;
    return filter === 'waiting' ? r.slot.confirmedAt === null : problemsOf(r.slot).length > 0;
  });
  const isFull = filled >= capacity;
  const overflowWarning = isFull ? `Группа заполнена (${filled}/${capacity}). Команда встанет в слот ${filled + 1} — это перевес: проверьте баннер и резерв.` : null;

  const tabs: Array<{ key: Filter; label: string; count: number }> = [
    { key: 'all', label: 'Все', count: rows.length },
    { key: 'waiting', label: 'Ждём', count: waiting.length },
    { key: 'problems', label: 'Проблемы', count: problems.length },
  ];

  function done(message: string) {
    setPicker(null);
    setNotice(message);
  }

  return (
    <section aria-labelledby="slots-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="slots-title" className="text-lg font-bold">
          Слоты
        </h2>
        <div role="tablist" aria-label="Фильтр слотов" className="flex gap-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={filter === t.key}
              onClick={() => setFilter(t.key)}
              className={`min-h-11 rounded-2xl px-4 text-sm font-medium ${filter === t.key ? 'bg-accent text-white' : 'border border-line text-muted hover:text-white'}`}
            >
              {t.label} <span className="tabular-nums opacity-80">{t.count}</span>
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <p role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="shrink-0 text-xs underline">
            Скрыть
          </button>
        </p>
      )}

      {picker && (
        <TeamPicker
          tournamentId={tournamentId}
          groupId={groupId}
          target={picker}
          overflowWarning={overflowWarning}
          canCreate={canCreateTeams}
          onDone={done}
          onCancel={() => setPicker(null)}
        />
      )}

      {visible.length === 0 ? (
        <p className="rounded-card border border-dashed border-line p-6 text-center text-sm text-muted">
          {filter === 'waiting' ? 'Все команды подтвердили участие.' : filter === 'problems' ? 'Проблем нет: у всех есть логотип и капитан.' : 'Слотов нет.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((r) =>
            r.kind === 'free' ? (
              <li key={`free-${r.slotNumber}`} className="flex min-h-16 items-center gap-3 rounded-card border border-dashed border-line bg-bg/30 px-4 py-3">
                <span className="w-8 text-center text-lg font-black tabular-nums text-muted">{slotNumberLabel(r.slotNumber)}</span>
                <span className="flex-1 text-sm text-muted">Свободно</span>
                {canEdit && (
                  <button type="button" onClick={() => setPicker({ mode: 'claim', slotNumber: r.slotNumber })} className={uiButtonClass('ghost')}>
                    Вписать
                  </button>
                )}
              </li>
            ) : (
              <SlotCard
                key={r.slot.id}
                slot={r.slot}
                tournamentId={tournamentId}
                groupId={groupId}
                siblings={siblings}
                canEdit={canEdit}
                nextStage={nextStage}
                canAdvance={canAdvance}
                onReplace={() => setPicker({ mode: 'replace', slotId: r.slot.id, slotNumber: r.slot.slotNumber })}
              />
            ),
          )}
        </ul>
      )}

      {canEdit && isFull && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warn/30 bg-warn/5 p-4">
          <p className="text-sm text-warn">Все {capacity} мест заняты. Можно вписать команду сверх лимита — появится предупреждение о перевесе.</p>
          <button type="button" onClick={() => setPicker({ mode: 'claim', slotNumber: null })} className={uiButtonClass('ghost')}>
            Вписать сверх лимита
          </button>
        </div>
      )}
    </section>
  );
}

function SlotCard({
  slot,
  tournamentId,
  groupId,
  siblings,
  canEdit,
  nextStage,
  canAdvance,
  onReplace,
}: {
  slot: BoardSlot & { team: NonNullable<BoardSlot['team']> };
  tournamentId: string;
  groupId: string;
  siblings: PanelGroupSummary[];
  canEdit: boolean;
  nextStage: { id: string; name: string } | null;
  canAdvance: boolean;
  onReplace: () => void;
}) {
  const team = slot.team;
  const primary = team.captains?.find((c) => c.isPrimary) ?? null;
  const extra = team.captains?.find((c) => !c.isPrimary) ?? null;
  const issues = problemsOf(slot);
  return (
    <li className={`rounded-card border bg-card p-3 shadow-card ${slot.overCapacity ? 'border-warn/50' : 'border-line'}`}>
      <div className="flex items-center gap-3">
        <span className="w-8 text-center text-lg font-black tabular-nums">{slotNumberLabel(slot.slotNumber)}</span>
        <TeamAvatar tag={team.tag} logoUrl={team.logoUrl} size={44} />
        <div className="min-w-0 flex-1">
          <Link href={`/panel/teams/${team.id}`} className="block truncate font-semibold hover:text-accent-text">
            <span className="text-hi">[{team.tag}]</span> {team.name}
            {slot.isVip && (
              <span className="ml-1.5 text-gold" title="VIP" aria-label="VIP">
                ★
              </span>
            )}
          </Link>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
            {team.captains === null ? (
              <span>Контакты скрыты</span>
            ) : primary ? (
              <span>
                Кеп: {primary.username ? `@${primary.username}` : `ID ${primary.telegramUserId}`}
              </span>
            ) : (
              <span className="text-warn">Капитан не указан</span>
            )}
            {extra && <span>Доп. кеп: {extra.username ? `@${extra.username}` : `ID ${extra.telegramUserId}`}</span>}
            <span>{slotSourceLabel[slot.source]}</span>
          </div>
          <SlotProgress slot={slot} tournamentId={tournamentId} nextStage={nextStage} canAdvance={canAdvance} />
        </div>
        <div className="hidden items-center gap-1.5 sm:flex">
          {slot.paid && (
            <span title="Слот оплачен" aria-label="Оплачено" className="rounded-full bg-gold/15 px-1.5 text-xs font-bold text-gold">
              ₽
            </span>
          )}
          <span title={slot.confirmedAt ? 'Участие подтверждено' : 'Ждём подтверждения'} className={slot.confirmedAt ? 'text-ok' : 'text-warn'} aria-label={slot.confirmedAt ? 'Подтверждено' : 'Ждём подтверждения'}>
            {slot.confirmedAt ? '✓' : '⏳'}
          </span>
          <span title={team.captainStartedBot ? 'Капитан на связи с ботом' : 'Капитан ещё не запускал бота'} aria-label={team.captainStartedBot ? 'На связи' : 'Нет связи с ботом'} className={team.captainStartedBot ? 'text-ok' : 'text-muted'}>
            ✉
          </span>
        </div>
        {canEdit && (
          <details className="relative">
            <summary className={uiButtonClass('subtle', 'min-w-11 list-none px-3')} aria-label={`Действия со слотом ${slot.slotNumber}`}>
              …
            </summary>
            <div className="absolute right-0 z-20 mt-2 w-[min(90vw,340px)] space-y-3 rounded-card border border-line bg-raised p-4 shadow-card">
              <UiActionForm action={setSlotConfirmedAction} submitLabel={slot.confirmedAt ? 'Снять подтверждение' : 'Отметить «подтверждено»'} variant="ghost" className="" submitClassName="w-full">
                <Hidden tournamentId={tournamentId} groupId={groupId} slotId={slot.id} />
                <input type="hidden" name="confirmed" value={slot.confirmedAt ? 'false' : 'true'} />
              </UiActionForm>
              <UiActionForm action={setSlotVipAction} submitLabel={slot.isVip ? 'Снять VIP' : 'Отметить VIP ★'} variant="ghost" className="" submitClassName="w-full">
                <Hidden tournamentId={tournamentId} groupId={groupId} slotId={slot.id} />
                <input type="hidden" name="vip" value={slot.isVip ? 'false' : 'true'} />
              </UiActionForm>
              <button type="button" onClick={onReplace} className={uiButtonClass('ghost', 'w-full')}>
                Изменить команду
              </button>
              {team.logoUrl && (
                <a href={team.logoUrl} target="_blank" rel="noopener noreferrer" download className={uiButtonClass('ghost', 'w-full')}>
                  Скачать логотип
                </a>
              )}
              {team.canEdit && (
                <UiActionForm action={uploadTeamLogoAction} submitLabel={team.logoUrl ? 'Заменить логотип' : 'Загрузить логотип'} variant="ghost" className="space-y-2" submitClassName="w-full" resetOnSuccess>
                  <input type="hidden" name="teamId" value={team.id} />
                  <label className="block text-xs text-muted">
                    PNG, JPG, WEBP до 3 МБ
                    <input name="file" type="file" required accept="image/png,image/jpeg,image/webp" className="mt-1 block w-full text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-card file:px-3 file:py-2 file:text-white" />
                  </label>
                </UiActionForm>
              )}
              {siblings.length > 1 && (
                <UiActionForm action={moveSlotAction} submitLabel="Переместить" variant="ghost" className="space-y-2" submitClassName="w-full">
                  <Hidden tournamentId={tournamentId} groupId={groupId} slotId={slot.id} />
                  <label className="block text-xs text-muted">
                    В группу
                    <select name="toGroupId" defaultValue={groupId} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm text-white">
                      {siblings.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} · {g.filled}/{g.capacity}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-muted">
                    Номер слота (пусто — первый свободный; занятый — обмен)
                    <input name="toSlotNumber" type="number" min={1} max={200} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm text-white" />
                  </label>
                </UiActionForm>
              )}
              <UiActionForm action={releaseSlotAction} submitLabel="Удалить команду из группы" variant="danger" confirmLabel="Убрать из слота" className="" submitClassName="w-full">
                <Hidden tournamentId={tournamentId} groupId={groupId} slotId={slot.id} />
              </UiActionForm>
            </div>
          </details>
        )}
      </div>
      {issues.length > 0 && <p className="mt-2 pl-11 text-xs text-warn">Проблемы: {issues.join(', ')}</p>}
      {slot.overCapacity && (
        <div className="mt-2 pl-11">
          <UiBadge tone="warn">Перевес</UiBadge>
        </div>
      )}
    </li>
  );
}

/** «→ Полуфинал» (с отменой) или «Выбыла» (с пропуском в следующую стадию). */
function SlotProgress({
  slot,
  tournamentId,
  nextStage,
  canAdvance,
}: {
  slot: BoardSlot & { team: NonNullable<BoardSlot['team']> };
  tournamentId: string;
  nextStage: { id: string; name: string } | null;
  canAdvance: boolean;
}) {
  const p = slot.progress;
  if (p?.kind === 'advanced') {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-ok/30 bg-ok/10 px-2.5 py-1 text-xs font-semibold text-ok">✓ {p.stageName}</span>
        {canAdvance && !p.registered && (
          <UiActionForm action={removeQualificationAction} submitLabel="↺ Отменить" variant="subtle" className="" submitClassName="min-h-8 px-2.5 py-1 text-xs">
            <input type="hidden" name="tournamentId" value={tournamentId} />
            <input type="hidden" name="stageId" value={p.stageId} />
            <input type="hidden" name="qualificationId" value={p.qualificationId} />
          </UiActionForm>
        )}
      </div>
    );
  }
  // Пока группа не сыграна, статуса нет: «выбыла» и пропуск дальше — после её завершения
  if (p?.kind !== 'out') return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <span className="rounded-full border border-line bg-white/5 px-2.5 py-1 text-xs font-medium text-muted">Выбыла</span>
      {canAdvance && nextStage && (
        <UiActionForm action={addQualificationAction} submitLabel={`→ ${nextStage.name}`} variant="subtle" className="" submitClassName="min-h-8 px-2.5 py-1 text-xs">
          <input type="hidden" name="tournamentId" value={tournamentId} />
          <input type="hidden" name="stageId" value={nextStage.id} />
          <input type="hidden" name="teamId" value={slot.team.id} />
        </UiActionForm>
      )}
    </div>
  );
}
