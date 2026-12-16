import { UiCard } from '@/components/ui/UiCard';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { uiButtonClass } from '@/components/ui/UiButton';
import { sendBannerAction } from '@/features/banners/group-banner.actions';
import type { BannerTarget } from '@/features/banners/group-banner.service';

/** «Баннер группы»: картинка 1920×1080 со слотами и временем — скачать или отправить в тему. */
export function GroupBannerCard({
  tournamentId,
  groupId,
  filled,
  capacity,
  targets,
  canPublish,
}: {
  tournamentId: string;
  groupId: string;
  filled: number;
  capacity: number;
  targets: BannerTarget[];
  canPublish: boolean;
}) {
  const src = `/api/panel/group-banner?tournamentId=${tournamentId}&groupId=${groupId}`;
  return (
    <UiCard as="section" className="space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">Баннер группы</h2>
        <span className="text-sm text-muted">
          {filled} из {capacity} мест
        </span>
      </div>
      <a href={src} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-2xl border border-line bg-bg">
        <img src={src} alt="Баннер группы" width={1920} height={1080} loading="lazy" className="aspect-video h-auto w-full" />
      </a>
      <div className="flex flex-wrap items-end gap-2">
        <a href={`${src}&download=1`} className={uiButtonClass('ghost')}>
          Скачать PNG
        </a>
        {canPublish && targets.length > 0 && (
          <UiActionForm action={sendBannerAction} submitLabel="Отправить в тему" pendingText="Отправляем…" className="flex flex-1 flex-wrap items-end gap-2" fieldLabels={{ bindingId: 'Тема' }}>
            <input type="hidden" name="tournamentId" value={tournamentId} />
            <input type="hidden" name="groupId" value={groupId} />
            <div className="min-w-[14rem] flex-1">
              <UiSelect label="Тема" name="bindingId" options={targets.map((t) => ({ value: t.id, label: t.label }))} />
            </div>
          </UiActionForm>
        )}
      </div>
      {canPublish && targets.length === 0 && <p className="text-xs text-muted">Чтобы отправлять в Telegram, привяжите тему турнира (/teamlist или /results в чате).</p>}
      <p className="text-xs text-muted">Фон — шапка турнира, если она загружена. Баннер перерисовывается при каждом открытии: после замены команды просто обновите страницу.</p>
    </UiCard>
  );
}
