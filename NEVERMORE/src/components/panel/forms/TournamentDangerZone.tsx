'use client';

import { useFormState } from 'react-dom';
import { UiConfirmSubmit } from '@/components/ui/UiConfirmSubmit';
import { UiSubmitButton } from '@/components/ui/UiSubmitButton';
import { UiFormMessage } from '@/components/ui/UiFormMessage';
import { deleteTournamentAction, publishTournamentAction } from '@/features/tournaments/tournaments.actions';

export function TournamentPublishForm({ id, published }: { id: string; published: boolean }) {
  const [state, action] = useFormState(publishTournamentAction, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="publish" value={published ? 'false' : 'true'} />
      <p className="text-sm text-muted">
        {published
          ? 'Турнир виден всем на сайте. Скрытие вернёт его в черновики.'
          : 'Черновик не виден зрителям. После публикации страница турнира появится на сайте.'}
      </p>
      <UiFormMessage state={state} />
      <UiSubmitButton variant={published ? 'ghost' : 'primary'} pendingText="Применяем…">
        {published ? 'Скрыть с сайта' : 'Опубликовать'}
      </UiSubmitButton>
    </form>
  );
}

export function TournamentDeleteForm({ id }: { id: string }) {
  const [state, action] = useFormState(deleteTournamentAction, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-muted">Удаление необратимо: пропадут стадии, группы и слоты турнира. Запись останется в журнале действий.</p>
      <UiFormMessage state={state} />
      <UiConfirmSubmit label="Удалить турнир" confirmLabel="Удалить навсегда" />
    </form>
  );
}
