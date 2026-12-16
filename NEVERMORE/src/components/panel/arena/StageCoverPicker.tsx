import Link from 'next/link';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { setStageCoverAction } from '@/features/stages/stages.actions';
import type { MediaHeader } from '@/features/media/media-library.service';

/** Обложка стадии из библиотеки «Шапок»: сетка превью, текущая подсвечена, «Снять» — вернуть шапку турнира. */
export function StageCoverPicker({ tournamentId, stageId, headers, currentPath }: { tournamentId: string; stageId: string; headers: MediaHeader[]; currentPath: string | null }) {
  return (
    <details className="rounded-2xl border border-line bg-bg/30 p-3">
      <summary className="cursor-pointer text-sm font-semibold">Обложка стадии{headers.length ? ` · ${headers.length} в библиотеке` : ''}</summary>
      {headers.length === 0 ? (
        <p className="pt-3 text-xs text-muted">
          Библиотека пуста. Загрузите фоны в <Link href="/panel/headers" className="text-accent-text underline">«Шапки»</Link> — их можно ставить на турниры и стадии.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 pt-3 sm:grid-cols-3">
          {headers.map((h) => {
            const current = h.path === currentPath;
            return (
              <li key={h.id} className={`overflow-hidden rounded-xl border ${current ? 'border-accent ring-2 ring-accent/40' : 'border-line'}`}>
                <img src={h.url} alt={h.label ?? 'Обложка'} loading="lazy" className="aspect-video w-full object-cover" />
                <div className="p-2">
                  {current ? (
                    <div className="text-xs font-semibold text-accent-text">Стоит сейчас</div>
                  ) : (
                    <UiActionForm action={setStageCoverAction} submitLabel="Поставить" variant="ghost" className="" submitClassName="w-full text-xs">
                      <input type="hidden" name="tournamentId" value={tournamentId} />
                      <input type="hidden" name="stageId" value={stageId} />
                      <input type="hidden" name="assetId" value={h.id} />
                    </UiActionForm>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {currentPath && (
        <UiActionForm action={setStageCoverAction} submitLabel="Снять обложку" variant="subtle" className="pt-2">
          <input type="hidden" name="tournamentId" value={tournamentId} />
          <input type="hidden" name="stageId" value={stageId} />
          <input type="hidden" name="assetId" value="" />
        </UiActionForm>
      )}
    </details>
  );
}
