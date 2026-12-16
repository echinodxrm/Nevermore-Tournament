import { UiInput } from '@/components/ui/UiInput';
import { UiTextarea } from '@/components/ui/UiTextarea';
import { UiCheckbox } from '@/components/ui/UiCheckbox';

/** Поля карточки команды (создание и изменение). */
export function TeamFields({ defaults, idPrefix }: { idPrefix: string; defaults?: { name: string; tag: string; aliases: string[]; note: string | null } }) {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-[1fr_180px]">
        <UiInput id={`${idPrefix}-name`} label="Название" name="name" required maxLength={48} defaultValue={defaults?.name} placeholder="Nevermore Esports" />
        <UiInput id={`${idPrefix}-tag`} label="Тег" name="tag" required maxLength={12} defaultValue={defaults?.tag} placeholder="NVM" hint="Показывается как [NVM]" />
      </div>
      <UiTextarea
        id={`${idPrefix}-aliases`}
        label="Алиасы"
        name="aliases"
        rows={2}
        maxLength={2000}
        defaultValue={defaults?.aliases.join(', ')}
        hint="Другие написания через запятую — для поиска, Excel и скриншотов (этап 5)"
      />
      <UiTextarea id={`${idPrefix}-note`} label="Заметка организатора" name="note" rows={2} maxLength={1000} defaultValue={defaults?.note ?? ''} hint="Видна только в панели" />
      <UiCheckbox
        id={`${idPrefix}-confirm`}
        name="confirmNew"
        label="Это новая команда, а не дубль"
        hint="Отметьте, если система нашла похожие названия, но это действительно другая команда"
      />
    </>
  );
}
