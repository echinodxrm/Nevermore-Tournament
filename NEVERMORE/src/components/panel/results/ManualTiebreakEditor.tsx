'use client';

import { useState, useTransition } from 'react';
import { uiButtonClass } from '@/components/ui/UiButton';
import { setManualOrderAction } from '@/features/results/results.actions';

type TiedTeam = { id: string; label: string };

/**
 * Последний тай-брейк — решение судьи (5C). Показываются только команды, совпавшие по всей
 * цепочке критериев; судья расставляет их порядок, остальные строки таблицы не меняются.
 */
export function ManualTiebreakEditor({
  tournamentId,
  groupId,
  tiedGroups,
  currentOrder,
}: {
  tournamentId: string;
  groupId: string;
  tiedGroups: TiedTeam[][];
  currentOrder: string[];
}) {
  const [groups, setGroups] = useState(tiedGroups);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function move(gi: number, index: number, delta: -1 | 1) {
    setGroups((prev) =>
      prev.map((g, i) => {
        if (i !== gi) return g;
        const next = [...g];
        const target = index + delta;
        if (target < 0 || target >= next.length) return g;
        const tmp = next[index] as TiedTeam;
        next[index] = next[target] as TiedTeam;
        next[target] = tmp;
        return next;
      }),
    );
  }

  function save(order: string[]) {
    setMessage(null);
    startTransition(async () => {
      const res = await setManualOrderAction({ tournamentId, groupId, order });
      setMessage(res.ok ? { ok: true, text: res.message ?? 'Сохранено' } : { ok: false, text: res.error });
    });
  }

  const tiedIds = new Set(groups.flat().map((t) => t.id));
  const merged = [...groups.flat().map((t) => t.id), ...currentOrder.filter((id) => !tiedIds.has(id))];

  return (
    <section aria-label="Решение судьи по ничьим" className="space-y-3 rounded-card border border-warn/40 bg-warn/5 p-4">
      <h3 className="font-bold text-warn">{groups.length > 0 ? 'Ничья по всем критериям' : 'Решения судьи по ничьим'}</h3>
      <p className="text-sm text-muted">
        {groups.length > 0
          ? 'Расставьте порядок команд внутри каждой ничьей. Решение записывается в журнал действий.'
          : 'Порядок части команд в таблице задан судьёй. Его можно сбросить — тогда снова появится отметка ничьей.'}
      </p>
      {groups.map((g, gi) => (
        <ol key={g.map((t) => t.id).join('-')} className="space-y-1 rounded-2xl border border-line bg-bg/40 p-2">
          {g.map((t, i) => (
            <li key={t.id} className="flex items-center gap-2">
              <span className="w-6 text-center text-xs text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{t.label}</span>
              <button type="button" onClick={() => move(gi, i, -1)} disabled={i === 0} className={uiButtonClass('subtle', 'min-w-11 px-3')} aria-label={`Поднять ${t.label}`}>
                ↑
              </button>
              <button type="button" onClick={() => move(gi, i, 1)} disabled={i === g.length - 1} className={uiButtonClass('subtle', 'min-w-11 px-3')} aria-label={`Опустить ${t.label}`}>
                ↓
              </button>
            </li>
          ))}
        </ol>
      ))}
      <div className="flex flex-wrap gap-2">
        {groups.length > 0 && (
          <button type="button" disabled={pending} onClick={() => save(merged)} className={uiButtonClass('primary')}>
            {pending ? 'Сохраняем…' : 'Сохранить решение'}
          </button>
        )}
        {currentOrder.length > 0 && (
          <button type="button" disabled={pending} onClick={() => save([])} className={uiButtonClass('ghost')}>
            Сбросить все решения судьи
          </button>
        )}
      </div>
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-ok' : 'text-danger'}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
