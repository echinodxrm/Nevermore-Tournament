'use client';

import { useFormState } from 'react-dom';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiSubmitButton } from '@/components/ui/UiSubmitButton';
import { UiFormMessage } from '@/components/ui/UiFormMessage';
import { createTournamentAction, updateTournamentAction } from '@/features/tournaments/tournaments.actions';
import type { PanelTournament } from '@/features/tournaments/tournaments.types';
import { toMskInputValue as toMskInput } from '@/lib/helpers.format';

export function TournamentForm({ tournament }: { tournament?: PanelTournament }) {
  const [state, action] = useFormState(tournament ? updateTournamentAction : createTournamentAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="space-y-4">
      {tournament && <input type="hidden" name="id" value={tournament.id} />}
      <UiInput label="Название" name="title" required maxLength={120} defaultValue={tournament?.title} error={fe?.title} placeholder="Nevermore Cup: Зима" />
      <div className="space-y-1.5">
        <label htmlFor="f-description" className="block text-sm font-medium">
          Описание
        </label>
        <textarea
          id="f-description"
          name="description"
          rows={4}
          maxLength={4000}
          defaultValue={tournament?.description}
          className="w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 text-sm outline-none focus:border-accent"
          placeholder="Формат, правила, контакты — что увидят зрители на странице турнира"
        />
        {fe?.description && <p className="text-xs text-danger">{fe.description}</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <UiInput label="Начало (МСК)" name="startsAt" type="datetime-local" defaultValue={toMskInput(tournament?.startsAt ?? null)} error={fe?.startsAt} />
        <UiInput label="Окончание (МСК)" name="endsAt" type="datetime-local" defaultValue={toMskInput(tournament?.endsAt ?? null)} error={fe?.endsAt} />
        <UiInput label="Формат" name="formatText" maxLength={200} defaultValue={tournament?.formatText ?? ''} hint="Например: TPP Squad, 4 стадии" error={fe?.formatText} />
        <UiInput label="Призовой фонд" name="prizeText" maxLength={200} defaultValue={tournament?.prizeText ?? ''} hint="Как показать зрителям: «50 000 ₽»" error={fe?.prizeText} />
      </div>
      {tournament && (
        <UiSelect
          label="Статус"
          name="status"
          defaultValue={tournament.status}
          options={[
            { value: 'upcoming', label: 'Скоро' },
            { value: 'live', label: 'Идёт' },
            { value: 'finished', label: 'Завершён' },
          ]}
        />
      )}
      <UiFormMessage state={state} />
      <UiSubmitButton pendingText={tournament ? 'Сохраняем…' : 'Создаём…'}>{tournament ? 'Сохранить' : 'Создать черновик'}</UiSubmitButton>
    </form>
  );
}
