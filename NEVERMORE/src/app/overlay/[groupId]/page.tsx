import type { Metadata } from 'next';
import { OverlayBoard } from '@/components/overlay/OverlayBoard';
import { getOverlayData } from '@/features/overlay/overlay.service';
import { parseOverlayOptions } from '@/features/overlay/overlay-view.helpers';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Оверлей', robots: { index: false, follow: false } };

/**
 * Страница для OBS → Источник «Браузер». Фон прозрачный, шапки и подвала сайта нет.
 * Параметры: view=table|top|ticker, rows=N, logos=0 (без логотипов), title=0 (без шапки).
 */
export default async function OverlayPage({ params, searchParams }: { params: { groupId: string }; searchParams: Record<string, string | string[] | undefined> }) {
  const options = parseOverlayOptions(searchParams);
  let data = null;
  try {
    data = await getOverlayData(params.groupId);
  } catch {
    data = null;
  }
  return (
    <main id="main" className={options.view === 'ticker' ? 'fixed inset-x-0 bottom-0' : 'p-4'}>
      {/* OBS накладывает страницу поверх видео: фон сайта убираем только здесь */}
      <style>{'html,body{background:transparent!important;min-height:0!important;overflow:hidden}'}</style>
      {data ? (
        <OverlayBoard groupId={params.groupId} initial={data} options={options} />
      ) : (
        <div className="inline-block rounded-xl bg-[#09070A]/90 px-4 py-3 text-sm text-white/80">
          Оверлей недоступен: группа не найдена или турнир ещё не опубликован. Обновите источник после публикации.
        </div>
      )}
    </main>
  );
}
