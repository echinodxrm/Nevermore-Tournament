'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KIND_LABEL, searchCommands, type CommandItem } from '@/features/command/command-search';

/**
 * Палитра команд панели: Ctrl+K / ⌘K или кнопка «Поиск». Турниры, группы и разделы — с клавиатуры:
 * стрелки, Enter, Esc. Пункты грузятся при первом открытии и только те, к которым есть доступ.
 */
export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CommandItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [mac, setMac] = useState(false);

  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  const show = useCallback(() => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setOpen(true);
    setQuery('');
    setIndex(0);
  }, []);
  const hide = useCallback(() => {
    setOpen(false);
    returnFocus.current?.focus?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) hide();
        else show();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, show, hide]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    document.body.style.overflow = 'hidden';
    if (items === null) {
      fetch('/api/panel/command', { headers: { accept: 'application/json' } })
        .then((r) => r.json())
        .then((j: { ok: boolean; data?: { items: CommandItem[] }; error?: { message: string } }) => {
          if (j.ok && j.data) setItems(j.data.items);
          else setError(j.error?.message ?? 'Не удалось загрузить');
        })
        .catch(() => setError('Нет соединения'));
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [open, items]);

  const results = useMemo(() => (items ? searchCommands(items, query) : []), [items, query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const go = (item: CommandItem | undefined) => {
    if (!item) return;
    setOpen(false);
    router.push(item.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      hide();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[index]);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-white/[0.04] px-3 text-sm text-muted ring-1 ring-inset ring-line transition hover:bg-white/[0.07] hover:text-white md:min-w-[220px]"
        aria-haspopup="dialog"
      >
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" strokeLinecap="round" />
        </svg>
        <span className="hidden md:inline">Турнир, группа, раздел…</span>
        <kbd className="ml-auto hidden rounded-md bg-white/[0.06] px-1.5 py-0.5 font-sans text-[11px] text-white/60 md:inline">{mac ? '⌘K' : 'Ctrl K'}</kbd>
        <span className="sr-only">Поиск по панели</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[12vh]" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && hide()}>
          <div aria-hidden className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-sm" />
          <div role="dialog" aria-modal="true" aria-label="Поиск по панели" className="relative w-full max-w-xl animate-slide-down overflow-hidden rounded-2xl border border-white/10 bg-[#151116] shadow-lift" onKeyDown={onKeyDown}>
            <div className="flex items-center gap-3 border-b border-white/[0.06] px-4">
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5 shrink-0 text-muted">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setIndex(0);
                }}
                placeholder="Найти турнир, группу или раздел"
                aria-label="Запрос"
                aria-controls="nm-command-list"
                aria-activedescendant={results[index] ? `nm-cmd-${results[index].id}` : undefined}
                className="h-14 w-full bg-transparent text-base text-white outline-none placeholder:text-muted/70"
              />
              <kbd className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-white/60">Esc</kbd>
            </div>
            <ul id="nm-command-list" ref={listRef} role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
              {error && <li className="px-3 py-6 text-center text-sm text-danger">{error}</li>}
              {!error && items === null && (
                <li className="space-y-2 p-1" aria-busy="true">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="nm-skeleton h-10" />
                  ))}
                </li>
              )}
              {items !== null && results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Ничего не нашлось. Попробуйте часть названия.</li>}
              {results.map((r, i) => (
                <li
                  key={r.id}
                  id={`nm-cmd-${r.id}`}
                  role="option"
                  aria-selected={i === index}
                  data-index={i}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => go(r)}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${i === index ? 'bg-white/[0.07]' : ''}`}
                >
                  <span
                    className={`w-[4.5rem] shrink-0 text-[11px] font-semibold ${
                      r.kind === 'action' ? 'text-accent-text' : r.kind === 'tournament' ? 'text-gold' : r.kind === 'group' ? 'text-zone' : 'text-muted'
                    }`}
                  >
                    {KIND_LABEL[r.kind]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{r.label}</span>
                    {r.sub && <span className="block truncate text-xs text-muted">{r.sub}</span>}
                  </span>
                  {i === index && (
                    <kbd aria-hidden className="text-xs text-white/40">
                      ↵
                    </kbd>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
