import { UiCard } from '@/components/ui/UiCard';
import { UiCopyButton } from '@/components/ui/UiCopyButton';
import { uiButtonClass } from '@/components/ui/UiButton';

const VARIANTS = [
  { query: '', title: 'Таблица группы', size: '460 × 800', hint: 'Сбоку от картинки игры. Сколько строк — rows=12.' },
  { query: '?view=top&rows=5', title: 'Топ-5 крупно', size: '600 × 420', hint: 'Между играми или на заставке.' },
  { query: '?view=ticker', title: 'Бегущая строка', size: '1920 × 64', hint: 'Полоса внизу экрана со всеми командами.' },
];

/** Ссылки для OBS → «Источник: Браузер». Страница прозрачная и обновляется сама. */
export function OverlayLinksCard({ baseUrl, groupId }: { baseUrl: string; groupId: string }) {
  return (
    <UiCard as="section" className="space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="text-lg font-bold">Оверлей для трансляции</h2>
        <p className="text-sm text-muted">
          В OBS добавьте источник «Браузер» и вставьте ссылку. Фон прозрачный, таблица обновляется каждые 15 секунд и показывает только опубликованные игры. Работает, когда турнир
          опубликован и виден на сайте.
        </p>
      </div>
      <ul className="divide-y divide-line/60 rounded-2xl border border-line">
        {VARIANTS.map((v) => {
          const url = `${baseUrl}/overlay/${groupId}${v.query}`;
          return (
            <li key={v.title} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-sm font-semibold">
                  {v.title} <span className="font-normal text-muted">· {v.size}</span>
                </div>
                <div className="truncate font-mono text-xs text-hi" title={url}>
                  {url}
                </div>
                <div className="text-xs text-muted">{v.hint}</div>
              </div>
              <div className="flex gap-2">
                <UiCopyButton value={url} />
                <a href={url} target="_blank" rel="noopener noreferrer" className={uiButtonClass('subtle')}>
                  Открыть
                </a>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">Без логотипов — logos=0, без шапки — title=0. Параметры добавляются через «&».</p>
    </UiCard>
  );
}
