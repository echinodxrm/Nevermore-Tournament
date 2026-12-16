'use client';

import { useState } from 'react';
import { NewsBody } from '@/components/news/NewsBody';

/** Текст новости: вкладки «Текст / Превью» — видно, как пост будет выглядеть на сайте. */
export function NewsBodyEditor({ defaultValue = '' }: { defaultValue?: string }) {
  const [value, setValue] = useState(defaultValue);
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  return (
    <div className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <label htmlFor="news-body" className="text-sm font-medium text-white/90">
          Текст
        </label>
        <div role="tablist" aria-label="Режим" className="inline-flex rounded-lg bg-white/[0.04] p-0.5 ring-1 ring-inset ring-line">
          {(['edit', 'preview'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${tab === t ? 'bg-white text-bg' : 'text-muted hover:text-white'}`}
            >
              {t === 'edit' ? 'Текст' : 'Превью'}
            </button>
          ))}
        </div>
      </div>
      <textarea
        id="news-body"
        name="body"
        rows={14}
        maxLength={20000}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        hidden={tab !== 'edit'}
        placeholder={'## Подзаголовок\n\nАбзац текста. **Жирный** и [ссылка](https://t.me/канал).\n\n- пункт списка\n- ещё пункт'}
        className="w-full rounded-xl border border-line bg-black/30 px-4 py-3 font-mono text-sm leading-relaxed text-white outline-none transition placeholder:text-muted/50 hover:border-white/20 focus:border-accent focus:ring-4 focus:ring-accent/15"
      />
      {tab === 'preview' && (
        <div className="min-h-[18rem] rounded-xl border border-line bg-black/20 p-5">
          {value.trim() ? <NewsBody source={value} /> : <p className="text-sm text-muted">Текста пока нет.</p>}
        </div>
      )}
      <p className="text-xs text-muted">
        Разметка: <code className="text-white/80">## подзаголовок</code>, <code className="text-white/80">- список</code>, <code className="text-white/80">**жирный**</code>,{' '}
        <code className="text-white/80">[текст](https://…)</code>. Пустая строка — новый абзац.
      </p>
    </div>
  );
}
