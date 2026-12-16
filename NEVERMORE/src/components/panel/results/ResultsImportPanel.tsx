'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { uiButtonClass } from '@/components/ui/UiButton';
import { importScreenshotAction, importTableAction } from '@/features/import/results-import.actions';
import { buildTemplateCsv } from '@/features/import/results-import.parser';
import type { ImportPreview } from '@/features/import/results-import.service';

export type OcrInfo = { configured: boolean; used: number; limit: number | null };

type Mode = 'table' | 'screenshot';

/**
 * Импорт в редактор игры: файл .xlsx/.csv, вставка из таблицы или скриншот итогов.
 * Результат только заполняет строки редактора — сохраняет судья своей кнопкой.
 */
export function ResultsImportPanel({
  tournamentId,
  groupId,
  matchId,
  gameNumber,
  teams,
  ocr,
  onApply,
}: {
  tournamentId: string;
  groupId: string;
  matchId: string;
  gameNumber: number;
  teams: ReadonlyArray<{ tag: string; name: string }>;
  ocr: OcrInfo;
  onApply: (preview: ImportPreview) => void;
}) {
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('table');
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportPreview | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const sheetRef = useRef<HTMLInputElement>(null);
  const ocrLeft = ocr.limit === null ? null : Math.max(ocr.limit - ocr.used, 0);
  const ocrAvailable = ocr.configured && (ocrLeft === null || ocrLeft > 0);

  function downloadTemplate() {
    const blob = new Blob([buildTemplateCsv(teams)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `igra-${gameNumber}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function run() {
    setError(null);
    setReport(null);
    const form = new FormData();
    form.set('tournamentId', tournamentId);
    form.set('groupId', groupId);
    form.set('matchId', matchId);
    const file = fileRef.current?.files?.[0];
    if (file) form.set('file', file);
    if (mode === 'table' && textRef.current?.value) form.set('text', textRef.current.value);
    if (mode === 'table' && sheetRef.current?.value) form.set('sheetUrl', sheetRef.current.value);
    if (mode === 'screenshot' && !file) {
      setError('Выберите скриншот итогов матча');
      return;
    }
    start(async () => {
      const res = mode === 'table' ? await importTableAction(form) : await importScreenshotAction(form);
      if (!res.ok || !res.data) {
        setError(res.ok ? 'Не удалось прочитать данные' : res.error);
        return;
      }
      setReport(res.data);
      onApply(res.data);
      if (fileRef.current) fileRef.current.value = '';
      setFileName(null);
    });
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={uiButtonClass('ghost')} onClick={() => setOpen(true)}>
          Заполнить из файла{ocr.configured ? ' или скриншота' : ''}
        </button>
        <span className="text-xs text-muted">Excel, CSV, вставка из Google Таблиц</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-card border border-line bg-raised/40 p-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Источник данных">
        {(['table', 'screenshot'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            disabled={m === 'screenshot' && !ocr.configured}
            onClick={() => {
              setMode(m);
              setError(null);
              setFileName(null);
              if (fileRef.current) fileRef.current.value = '';
            }}
            className={`min-h-9 rounded-lg px-3 text-sm font-semibold transition ${mode === m ? 'bg-accent text-white' : 'bg-white/[0.04] text-muted hover:text-white'} disabled:opacity-40`}
          >
            {m === 'table' ? 'Таблица' : 'Скриншот'}
          </button>
        ))}
        <button type="button" onClick={() => setOpen(false)} className="ml-auto text-xs text-muted hover:text-white">
          Скрыть
        </button>
      </div>

      {mode === 'table' ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Колонки: команда (или тег), место, киллы; можно добавить «Игра», чтобы загрузить один файл на всю группу. Заголовки узнаются по-русски и по-английски.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${ids}-file`} className={uiButtonClass('subtle')}>
              Выбрать .xlsx или .csv
            </label>
            <input
              id={`${ids}-file`}
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
            />
            {fileName && <span className="max-w-[14rem] truncate text-xs text-hi">{fileName}</span>}
            <button type="button" onClick={downloadTemplate} className="text-sm text-accent-text underline-offset-4 hover:underline">
              Скачать шаблон с командами группы
            </button>
          </div>
          <label htmlFor={`${ids}-sheet`} className="block text-sm font-medium">
            …или ссылка на Google Таблицу
          </label>
          <input
            id={`${ids}-sheet`}
            ref={sheetRef}
            type="url"
            inputMode="url"
            placeholder="https://docs.google.com/spreadsheets/d/…#gid=0"
            className="w-full rounded-2xl border border-line bg-bg/60 px-4 py-2.5 text-sm outline-none focus:border-accent"
          />
          <p className="text-xs text-muted">Доступ «Все, у кого есть ссылка» (просмотр). Берётся открытый в ссылке лист.</p>
          <label htmlFor={`${ids}-text`} className="block text-sm font-medium">
            …или вставьте ячейки из таблицы
          </label>
          <textarea
            id={`${ids}-text`}
            ref={textRef}
            rows={4}
            placeholder={'Black Ravens\t1\t12\nNova Esports\t2\t7'}
            className="w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 font-mono text-xs outline-none focus:border-accent"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Скриншот итогового экрана матча (PNG, JPG, WEBP до 5 МБ). Распознавание делается дважды разными запросами — расхождения подсвечиваются. Проверьте все строки перед сохранением.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${ids}-shot`} className={uiButtonClass('subtle')}>
              Выбрать скриншот
            </label>
            <input id={`${ids}-shot`} ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)} />
            {fileName && <span className="max-w-[14rem] truncate text-xs text-hi">{fileName}</span>}
            <span className="text-xs text-muted">
              {ocrLeft === null ? 'Без лимита' : ocrAvailable ? `Осталось в этом месяце: ${ocrLeft} из ${ocr.limit}` : 'Лимит на месяц исчерпан или опция не подключена'}
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={run} disabled={pending || (mode === 'screenshot' && !ocrAvailable)} aria-busy={pending} className={uiButtonClass('primary')}>
          {pending ? (mode === 'screenshot' ? 'Распознаём… до минуты' : 'Читаем…') : 'Заполнить таблицу'}
        </button>
        <span className="text-xs text-muted">Строки редактора заполнятся, но не сохранятся — проверьте и нажмите «Сохранить игру».</span>
      </div>

      {error && (
        <p role="alert" className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}
      {report && <ImportReport report={report} />}
    </div>
  );
}

function ImportReport({ report }: { report: ImportPreview }) {
  const disputed = report.rows.filter((r) => r.disputed).length;
  const items: Array<{ tone: 'ok' | 'warn' | 'danger'; text: string }> = [{ tone: 'ok', text: `Заполнено команд: ${report.rows.length}` }];
  if (disputed) items.push({ tone: 'warn', text: `Требуют проверки: ${disputed} — подсвечены в таблице` });
  if (report.unmatched.length) items.push({ tone: 'danger', text: `Не узнали команды: ${report.unmatched.join(', ')} — впишите их вручную или добавьте алиас команде` });
  if (report.duplicates.length) items.push({ tone: 'warn', text: `Повторы (взята первая строка): ${report.duplicates.join(', ')}` });
  if (report.missing.length) items.push({ tone: 'warn', text: `Нет в данных: ${report.missing.join(', ')}` });
  for (const w of report.warnings) items.push({ tone: 'warn', text: w });
  const tones = { ok: 'text-ok', warn: 'text-warn', danger: 'text-danger' };
  return (
    <ul role="status" className="space-y-1 rounded-2xl border border-line bg-bg/40 px-4 py-3 text-sm">
      {items.map((i, n) => (
        <li key={n} className={tones[i.tone]}>
          {i.text}
        </li>
      ))}
    </ul>
  );
}
