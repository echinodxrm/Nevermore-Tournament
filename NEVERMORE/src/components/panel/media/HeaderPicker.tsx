import Link from 'next/link';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { pickTournamentHeaderAction } from '@/features/media/media.actions';
import type { MediaHeader } from '@/features/media/media-library.service';

/** Выбор шапки из библиотеки на странице турнира: превью-сетка, текущая подсвечена. */
export function HeaderPicker({ tournamentId, headers, currentPath }: { tournamentId: string; headers: MediaHeader[]; currentPath: string | null }) {
  if (headers.length === 0) {
    return (
      <p className="text-xs text-muted">
        В библиотеке пока пусто. Загруженные шапки сохраняются в <Link href="/panel/headers" className="text-accent-text underline">«Шапках»</Link> — их можно ставить в любые ваши турниры.
      </p>
    );
  }
  return (
    <details className="rounded-2xl border border-line bg-bg/30 p-3">
      <summary className="cursor-pointer text-sm font-semibold">Выбрать из библиотеки · {headers.length}</summary>
      <ul className="grid grid-cols-2 gap-2 pt-3">
        {headers.map((h) => {
          const current = h.path === currentPath;
          return (
            <li key={h.id} className={`overflow-hidden rounded-xl border ${current ? 'border-accent' : 'border-line'}`}>
              <img src={h.url} alt={h.label ?? 'Шапка'} loading="lazy" className="aspect-video w-full object-cover" />
              <div className="space-y-1 p-2">
                <div className="truncate text-xs text-muted">{h.label ?? 'Без подписи'}</div>
                {current ? (
                  <div className="text-xs font-semibold text-accent-text">Стоит сейчас</div>
                ) : (
                  <UiActionForm action={pickTournamentHeaderAction} submitLabel="Поставить" variant="ghost" className="space-y-1" submitClassName="w-full text-xs">
                    <input type="hidden" name="tournamentId" value={tournamentId} />
                    <input type="hidden" name="assetId" value={h.id} />
                  </UiActionForm>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Link href="/panel/headers" className="mt-2 inline-block text-xs text-accent-text underline">
        Открыть библиотеку
      </Link>
    </details>
  );
}
