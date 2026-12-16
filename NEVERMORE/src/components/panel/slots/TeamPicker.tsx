'use client';

import { useEffect, useId, useState, useTransition } from 'react';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { uiButtonClass } from '@/components/ui/UiButton';
import { claimSlotAction, quickCreateTeamAction, replaceSlotTeamAction, searchTeamsForSlotAction } from '@/features/slots/slots.actions';
import type { TeamPickItem } from '@/features/teams/teams.types';

export type PickerTarget = { mode: 'claim'; slotNumber: number | null } | { mode: 'replace'; slotId: string; slotNumber: number };

/**
 * «Вписать» в один клик: поиск по библиотеке (название, тег, алиасы) или быстрое создание.
 * Команды, уже стоящие в этой стадии, видны, но недоступны — сервер всё равно проверит.
 */
export function TeamPicker({
  tournamentId,
  groupId,
  target,
  overflowWarning,
  canCreate,
  onDone,
  onCancel,
}: {
  tournamentId: string;
  groupId: string;
  target: PickerTarget;
  overflowWarning: string | null;
  canCreate: boolean;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const ids = useId();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<TeamPickItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [newName, setNewName] = useState('');
  const [newTag, setNewTag] = useState('');

  useEffect(() => {
    const q = query.trim();
    if (q.length === 0) {
      setItems([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      const res = await searchTeamsForSlotAction({ tournamentId, groupId, query: q });
      if (cancelled) return;
      setSearching(false);
      if (res.ok) {
        setItems(res.data ?? []);
        setError(null);
      } else setError(res.error);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, tournamentId, groupId]);

  function pick(teamId: string) {
    setError(null);
    startTransition(async () => {
      const res =
        target.mode === 'replace'
          ? await replaceSlotTeamAction({ tournamentId, groupId, slotId: target.slotId, teamId })
          : await claimSlotAction({ tournamentId, groupId, teamId, slotNumber: target.slotNumber });
      if (res.ok) onDone(res.message ?? 'Готово');
      else setError(res.error);
    });
  }

  function create() {
    setError(null);
    startTransition(async () => {
      const res = await quickCreateTeamAction({
        tournamentId,
        groupId,
        name: newName,
        tag: newTag,
        slotNumber: target.mode === 'claim' ? target.slotNumber : null,
      });
      if (res.ok) onDone(res.message ?? 'Готово');
      else setError(res.fieldErrors ? `${res.error}: ${Object.values(res.fieldErrors).join('; ')}` : res.error);
    });
  }

  const title =
    target.mode === 'replace'
      ? `Замена команды в слоте ${target.slotNumber}`
      : target.slotNumber
        ? `Вписать в слот ${target.slotNumber}`
        : 'Вписать в первый свободный слот';

  return (
    <section aria-label={title} className="space-y-4 rounded-card border border-accent/50 bg-card p-4 shadow-glow">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">{title}</h3>
        <button type="button" onClick={onCancel} className={uiButtonClass('subtle', 'min-w-11 px-3')} aria-label="Закрыть">
          ✕
        </button>
      </div>
      {overflowWarning && target.mode === 'claim' && (
        <p className="rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">{overflowWarning}</p>
      )}
      <div className="space-y-1.5">
        <label htmlFor={`${ids}-q`} className="block text-sm font-medium">
          Поиск в библиотеке
        </label>
        <input
          id={`${ids}-q`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
          maxLength={48}
          placeholder="Название, тег или алиас"
          className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 text-sm outline-none focus:border-accent"
        />
      </div>
      <div aria-live="polite" className="space-y-2">
        {searching && <p className="text-xs text-muted">Ищем…</p>}
        {!searching && query.trim() && items.length === 0 && <p className="text-sm text-muted">Ничего не найдено. Создайте команду ниже.</p>}
        {items.length > 0 && (
          <ul className="divide-y divide-line/60 rounded-2xl border border-line">
            {items.map((t) => (
              <li key={t.id} className="flex items-center gap-3 p-3">
                <TeamAvatar tag={t.tag} logoUrl={t.logoUrl} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">
                    [{t.tag}] {t.name}
                  </div>
                  {t.inStageGroup && <div className="text-xs text-warn">Уже в группе «{t.inStageGroup}» этой стадии</div>}
                </div>
                <button type="button" disabled={pending || t.inStageGroup !== null} onClick={() => pick(t.id)} className={uiButtonClass('primary', 'shrink-0')}>
                  {target.mode === 'replace' ? 'Заменить' : 'Вписать'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {canCreate && target.mode === 'claim' && (
        <details className="rounded-2xl border border-line p-3">
          <summary className="cursor-pointer text-sm font-semibold">Новой команды нет в библиотеке</summary>
          <div className="grid gap-3 pt-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
            <div className="space-y-1.5">
              <label htmlFor={`${ids}-name`} className="block text-sm font-medium">
                Название
              </label>
              <input
                id={`${ids}-name`}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={48}
                className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 text-sm outline-none focus:border-accent"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${ids}-tag`} className="block text-sm font-medium">
                Тег
              </label>
              <input
                id={`${ids}-tag`}
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                maxLength={12}
                className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 text-sm uppercase outline-none focus:border-accent"
              />
            </div>
            <button type="button" disabled={pending || !newName.trim() || !newTag.trim()} onClick={create} className={uiButtonClass('primary')}>
              Создать и вписать
            </button>
          </div>
          <p className="pt-2 text-xs text-muted">Сначала проверьте поиск выше, чтобы не создать дубль. Капитанов и логотип добавите в карточке команды.</p>
        </details>
      )}
      {error && (
        <p role="alert" className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}
      {pending && <p className="text-xs text-muted">Сохраняем…</p>}
    </section>
  );
}
