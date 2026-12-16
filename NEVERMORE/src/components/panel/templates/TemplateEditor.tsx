'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { uiButtonClass } from '@/components/ui/UiButton';
import { saveTemplateLayoutAction } from '@/features/templates/templates.actions';
import { PRESET_LABELS, renderTable, rowBoxes, type RenderCtx } from '@/features/templates/table-renderer';
import {
  FIELD_LABELS,
  PRESET_IDS,
  TABLE_FIELDS,
  TEXT_KEYS,
  TEXT_LABELS,
  layoutFitsImage,
  layoutFontIds,
  newElementId,
  type PresetId,
  type TableColumn,
  type TableField,
  type TableLayout,
  type TableText,
  type TextKey,
} from '@/features/templates/table-template.schema';
import { clamp, evenOffsets, horizontalGuides, sampleRows, snap, verticalGuides } from '@/features/templates/template-editor.helpers';

/**
 * Редактор шаблона таблицы-картинки. Превью рисует тот же код, что и сервер (renderTable),
 * поэтому картинка в Telegram совпадает с тем, что видно здесь. Поверх превью — слой
 * с направляющими: строки (верх/низ, при ручном режиме — каждая), колонки и тексты.
 * Перетаскивание с привязкой (Alt — без привязки), стрелки — 1 px, Shift+стрелки — 10 px.
 */
type FontOption = { id: string; label: string };
type Selection = { kind: 'column' | 'text'; id: string } | { kind: 'rowTop' } | { kind: 'rowBottom' } | { kind: 'rowOffset'; index: number } | null;
type Drag = {
  sel: Exclude<Selection, null>;
  mode: 'move' | 'left' | 'right';
  startX: number;
  startY: number;
  orig: TableLayout;
};

const SNAP_PX = 6;
const GUIDE_KEY = 'nm-template-guide-dismissed';

function updateColumn(l: TableLayout, id: string, patch: Partial<TableColumn>): TableLayout {
  return { ...l, columns: l.columns.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

function updateText(l: TableLayout, id: string, patch: Partial<TableText>): TableLayout {
  return { ...l, texts: l.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)) };
}

export function TemplateEditor({
  template,
  fonts,
}: {
  template: { id: string; title: string; mode: 'grid' | 'preset'; width: number; height: number; layout: TableLayout };
  fonts: FontOption[];
}) {
  const { width: W, height: H } = template;
  const [layout, setLayout] = useState<TableLayout>(template.layout);
  const [title, setTitle] = useState(template.title);
  const [sel, setSel] = useState<Selection>(null);
  const [sample, setSample] = useState(Math.min(20, template.layout.rows.count + 2));
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [snapLines, setSnapLines] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [scale, setScale] = useState(0.5);
  const [assetsTick, setAssetsTick] = useState(0);
  const [showGuide, setShowGuide] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<Drag | null>(null);

  const change = useCallback((next: TableLayout | ((l: TableLayout) => TableLayout)) => {
    setLayout((prev) => (typeof next === 'function' ? next(prev) : next));
    setDirty(true);
    setStatus(null);
  }, []);

  // Подсказка по шагам — при первом открытии
  useEffect(() => {
    try {
      setShowGuide(window.localStorage.getItem(GUIDE_KEY) !== '1');
    } catch {
      setShowGuide(true);
    }
  }, []);

  function dismissGuide() {
    setShowGuide(false);
    try {
      window.localStorage.setItem(GUIDE_KEY, '1');
    } catch {
      /* хранилище недоступно — подсказка просто покажется снова */
    }
  }

  // Масштаб превью под ширину блока
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / W));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W]);

  // Фон своего дизайна
  useEffect(() => {
    if (template.mode !== 'grid') return;
    const img = new Image();
    img.onload = () => {
      bgRef.current = img;
      setAssetsTick((t) => t + 1);
    };
    img.src = `/api/panel/templates/${template.id}/background`;
  }, [template.id, template.mode]);

  // Шрифты: встроенный Inter и загруженные, на которые ссылается разметка
  const fontKey = layoutFontIds(layout).join(',');
  useEffect(() => {
    const faces: FontFace[] = [];
    const weights: Array<[string, string]> = [
      ['400', 'Regular'],
      ['600', 'SemiBold'],
      ['700', 'Bold'],
      ['900', 'Black'],
    ];
    for (const [w, name] of weights) faces.push(new FontFace('NM Inter', `url(/fonts/inter/Inter-${name}.otf)`, { weight: w }));
    for (const id of fontKey ? fontKey.split(',') : []) faces.push(new FontFace(`nmf-${id}`, `url(/api/panel/fonts/${id})`));
    let cancelled = false;
    Promise.allSettled(
      faces.map(async (f) => {
        await f.load();
        document.fonts.add(f);
      }),
    ).then(() => {
      if (!cancelled) setAssetsTick((t) => t + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [fontKey]);

  const rows = useMemo(() => sampleRows(sample), [sample]);
  const [skipped, setSkipped] = useState<number[]>([]);

  // Отрисовка превью
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const frame = requestAnimationFrame(() => {
      ctx.clearRect(0, 0, W, H);
      const out = renderTable({
        ctx: ctx as unknown as RenderCtx<CanvasImageSource>,
        width: W,
        height: H,
        layout,
        background: bgRef.current,
        logos: new Map(),
        rows,
        texts: { title: 'DIAMONDS EVENT', subtitle: 'RESULTS', stage: 'Qualifications', group: 'Группа A', date: '05.12.2026' },
        family: (ref) => (ref === 'inter' ? 'NM Inter' : `nmf-${ref}`),
      });
      setSkipped(out.skippedRanks);
    });
    return () => cancelAnimationFrame(frame);
  }, [layout, rows, W, H, assetsTick]);

  // ---------------------------------------------------------------
  // Перетаскивание
  // ---------------------------------------------------------------
  function toImage(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * H };
  }

  function startDrag(e: React.PointerEvent, s: Exclude<Selection, null>, mode: Drag['mode'] = 'move') {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = toImage(e);
    dragRef.current = { sel: s, mode, startX: p.x, startY: p.y, orig: layout };
    setSel(s);
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const p = toImage(e);
    const dx = p.x - d.startX;
    const dy = p.y - d.startY;
    const useSnap = !e.altKey;
    const th = SNAP_PX / scale;
    const l = d.orig;
    let sx: number | null = null;
    let sy: number | null = null;
    let next = l;
    if (d.sel.kind === 'column' || d.sel.kind === 'text') {
      const id = d.sel.id;
      const el = d.sel.kind === 'column' ? l.columns.find((c) => c.id === id) : l.texts.find((t) => t.id === id);
      if (!el) return;
      const vg = verticalGuides(l, W, id);
      let x = el.x;
      let width = el.width;
      if (d.mode === 'move') {
        x = clamp(el.x + dx, 0, W - el.width);
        if (useSnap) {
          const a = snap(x, vg, th);
          const b = snap(x + el.width, vg, th);
          const c = snap(x + el.width / 2, vg, th);
          if (a.guide !== null) {
            x = a.value;
            sx = a.guide;
          }
          else if (b.guide !== null) {
            x = b.value - el.width;
            sx = b.guide;
          }
          else if (c.guide !== null) {
            x = c.value - el.width / 2;
            sx = c.guide;
          }
        }
      } else if (d.mode === 'left') {
        let left = clamp(el.x + dx, 0, el.x + el.width - 4);
        if (useSnap) {
          const a = snap(left, vg, th);
          if (a.guide !== null) {
            left = a.value;
            sx = a.guide;
          }
        }
        width = el.x + el.width - left;
        x = left;
      } else {
        let right = clamp(el.x + el.width + dx, el.x + 4, W);
        if (useSnap) {
          const a = snap(right, vg, th);
          if (a.guide !== null) {
            right = a.value;
            sx = a.guide;
          }
        }
        width = right - el.x;
      }
      if (d.sel.kind === 'column') next = updateColumn(l, id, { x: Math.round(x), width: Math.round(width) });
      else {
        const t = el as TableText;
        let y = clamp(t.y + (d.mode === 'move' ? dy : 0), 0, H - 4);
        if (useSnap && d.mode === 'move') {
          const a = snap(y, horizontalGuides(l, H, id), th);
          if (a.guide !== null) {
            y = a.value;
            sy = a.guide;
          }
        }
        next = updateText(l, id, { x: Math.round(x), width: Math.round(width), y: Math.round(y) });
      }
    } else {
      const hg = horizontalGuides(l, H, null);
      const snapY = (v: number) => {
        if (!useSnap) return v;
        const a = snap(v, hg.filter((g) => g !== v), th);
        if (a.guide !== null) sy = a.guide;
        return a.value;
      };
      if (d.sel.kind === 'rowTop') {
        const top = Math.round(snapY(clamp(l.rows.top + dy, 0, l.rows.bottom - l.rows.count * 5)));
        // Ручные строки не сбиваются: двигается только первая
        next = { ...l, rows: { ...l.rows, top, offsets: l.rows.offsets ? [top, ...l.rows.offsets.slice(1).map((o) => Math.max(o, top + 4))] : null } };
      } else if (d.sel.kind === 'rowBottom') {
        const bottom = Math.round(snapY(clamp(l.rows.bottom + dy, l.rows.top + l.rows.count * 5, H)));
        next = { ...l, rows: { ...l.rows, bottom, offsets: l.rows.offsets ? l.rows.offsets.map((o) => Math.min(o, bottom - 4)) : null } };
      } else if (d.sel.kind === 'rowOffset' && l.rows.offsets) {
        const i = d.sel.index;
        const prev = i === 0 ? l.rows.top - 1000 : (l.rows.offsets[i - 1] as number) + 4;
        const nextLimit = i + 1 < l.rows.count ? (l.rows.offsets[i + 1] as number) - 4 : l.rows.bottom - 4;
        const value = Math.round(clamp((l.rows.offsets[i] as number) + dy, Math.max(0, prev), nextLimit));
        const offsets = [...l.rows.offsets];
        offsets[i] = value;
        next = { ...l, rows: { ...l.rows, offsets, top: i === 0 ? value : l.rows.top } };
      }
    }
    setSnapLines({ x: sx, y: sy });
    change(next);
  }

  function endDrag() {
    dragRef.current = null;
    setSnapLines({ x: null, y: null });
  }

  // Стрелки: сдвиг выделенного на 1 px (Shift — 10 px)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!sel) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      if (!dx && !dy) return;
      e.preventDefault();
      change((l) => {
        if (sel.kind === 'column') {
          const c = l.columns.find((x) => x.id === sel.id);
          return c ? updateColumn(l, sel.id, { x: clamp(c.x + dx, 0, W - c.width) }) : l;
        }
        if (sel.kind === 'text') {
          const t = l.texts.find((x) => x.id === sel.id);
          return t ? updateText(l, sel.id, { x: clamp(t.x + dx, 0, W - t.width), y: clamp(t.y + dy, 0, H - 4) }) : l;
        }
        if (sel.kind === 'rowTop') {
          const top = clamp(l.rows.top + dy, 0, l.rows.bottom - l.rows.count * 5);
          return { ...l, rows: { ...l.rows, top, offsets: l.rows.offsets ? [top, ...l.rows.offsets.slice(1).map((o) => Math.max(o, top + 4))] : null } };
        }
        if (sel.kind === 'rowBottom') return { ...l, rows: { ...l.rows, bottom: clamp(l.rows.bottom + dy, l.rows.top + l.rows.count * 5, H) } };
        if (sel.kind === 'rowOffset' && l.rows.offsets) {
          const offsets = [...l.rows.offsets];
          offsets[sel.index] = clamp((offsets[sel.index] as number) + dy, 0, l.rows.bottom - 4);
          return { ...l, rows: { ...l.rows, offsets } };
        }
        return l;
      });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, change, W, H]);

  // Предупреждение о несохранённых правках при уходе со страницы
  useEffect(() => {
    if (!dirty) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [dirty]);

  async function save() {
    const bounds = layoutFitsImage(layout, W, H);
    if (bounds) {
      setStatus({ ok: false, text: bounds });
      return;
    }
    setSaving(true);
    const r = await saveTemplateLayoutAction({ id: template.id, title, layout });
    setSaving(false);
    if (r.ok) setDirty(false);
    setStatus(r.ok ? { ok: true, text: r.message ?? 'Сохранено' } : { ok: false, text: r.error });
  }

  // ---------------------------------------------------------------
  // Слой разметки поверх превью
  // ---------------------------------------------------------------
  const boxes = rowBoxes(layout);
  const selectedColumn = sel?.kind === 'column' ? layout.columns.find((c) => c.id === sel.id) : undefined;
  const selectedText = sel?.kind === 'text' ? layout.texts.find((t) => t.id === sel.id) : undefined;
  const fontOptions = [{ id: 'inter', label: 'Inter (встроенный)' }, ...fonts];
  const px = (v: number) => `${v * scale}px`;

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <div className="space-y-3">
        {showGuide && (
          <div className="space-y-2 rounded-card border border-accent/40 bg-accent/10 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <b>Как разметить свой дизайн</b>
              <button type="button" onClick={dismissGuide} className="text-muted hover:text-white" aria-label="Скрыть подсказку">
                ✕
              </button>
            </div>
            <ol className="list-decimal space-y-1 pl-5 text-muted">
              <li>Красные линии «Верх» и «Низ» перетащите на верх первой и низ последней строки таблицы на картинке. Справа укажите число строк.</li>
              <li>Каждая колонка — рамка. Тащите её за середину, а края — за полоски слева и справа, чтобы попасть в ячейки.</li>
              <li>Рамки прилипают к краям картинки, центру и соседним колонкам. Alt — двигать без прилипания; стрелки — по 1 px, Shift — по 10 px.</li>
              <li>Если строки на картинке нарисованы неровно, включите «Каждая строка вручную» и подвиньте нужные.</li>
              <li>Шрифт, цвет, размер и выравнивание — справа у выбранной колонки. Затем «Сохранить».</li>
            </ol>
          </div>
        )}
        <div ref={wrapRef} className="w-full overflow-hidden rounded-card border border-line bg-bg">
          <div className="relative select-none" style={{ width: px(W), height: px(H) }} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} onPointerDown={() => setSel(null)}>
            <canvas ref={canvasRef} width={W} height={H} style={{ width: px(W), height: px(H) }} className="block" aria-label="Превью шаблона" />
            {/* Ряды */}
            {boxes.map((b, i) => (
              <div key={`row-${i}`} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/15" style={{ top: px(b.top) }} />
            ))}
            {layout.rows.offsets &&
              layout.rows.offsets.map((o, i) =>
                i === 0 ? null : (
                  <button
                    key={`off-${i}`}
                    type="button"
                    aria-label={`Строка ${i + 1}: верх`}
                    onPointerDown={(e) => startDrag(e, { kind: 'rowOffset', index: i })}
                    className={`absolute inset-x-0 h-2 -translate-y-1/2 cursor-ns-resize ${sel?.kind === 'rowOffset' && sel.index === i ? 'bg-warn/70' : 'bg-warn/20 hover:bg-warn/50'}`}
                    style={{ top: px(o) }}
                  />
                ),
              )}
            {(['rowTop', 'rowBottom'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-label={k === 'rowTop' ? 'Верх таблицы' : 'Низ таблицы'}
                onPointerDown={(e) => startDrag(e, { kind: k })}
                className="group absolute inset-x-0 h-3 -translate-y-1/2 cursor-ns-resize"
                style={{ top: px(k === 'rowTop' ? layout.rows.top : layout.rows.bottom) }}
              >
                <span className={`absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 ${sel?.kind === k ? 'bg-accent-strong' : 'bg-accent'}`} />
                <span className="absolute left-1 top-1/2 -translate-y-1/2 rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {k === 'rowTop' ? 'Верх' : 'Низ'} · {Math.round(k === 'rowTop' ? layout.rows.top : layout.rows.bottom)}
                </span>
              </button>
            ))}
            {/* Колонки */}
            {layout.columns.map((c) => {
              const active = sel?.kind === 'column' && sel.id === c.id;
              return (
                <div
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Колонка ${FIELD_LABELS[c.field]}`}
                  onPointerDown={(e) => startDrag(e, { kind: 'column', id: c.id })}
                  onFocus={() => setSel({ kind: 'column', id: c.id })}
                  className={`absolute cursor-move border ${active ? 'border-hi bg-hi/10' : 'border-hi/30 hover:border-hi/70'}`}
                  style={{ left: px(c.x), width: px(c.width), top: px(layout.rows.top), height: px(layout.rows.bottom - layout.rows.top) }}
                >
                  <span className="pointer-events-none absolute -top-5 left-0 whitespace-nowrap rounded bg-hi/90 px-1 text-[10px] font-bold text-bg">{FIELD_LABELS[c.field]}</span>
                  <span onPointerDown={(e) => startDrag(e, { kind: 'column', id: c.id }, 'left')} className="absolute inset-y-0 -left-1 w-2 cursor-ew-resize bg-hi/40" />
                  <span onPointerDown={(e) => startDrag(e, { kind: 'column', id: c.id }, 'right')} className="absolute inset-y-0 -right-1 w-2 cursor-ew-resize bg-hi/40" />
                </div>
              );
            })}
            {/* Тексты */}
            {layout.texts.map((t) => {
              const active = sel?.kind === 'text' && sel.id === t.id;
              return (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Текст ${TEXT_LABELS[t.key]}`}
                  onPointerDown={(e) => startDrag(e, { kind: 'text', id: t.id })}
                  onFocus={() => setSel({ kind: 'text', id: t.id })}
                  className={`absolute cursor-move border border-dashed ${active ? 'border-ok bg-ok/10' : 'border-ok/40 hover:border-ok'}`}
                  style={{ left: px(t.x), top: px(t.y), width: px(t.width), height: px(t.size * 1.15) }}
                >
                  <span onPointerDown={(e) => startDrag(e, { kind: 'text', id: t.id }, 'left')} className="absolute inset-y-0 -left-1 w-2 cursor-ew-resize bg-ok/40" />
                  <span onPointerDown={(e) => startDrag(e, { kind: 'text', id: t.id }, 'right')} className="absolute inset-y-0 -right-1 w-2 cursor-ew-resize bg-ok/40" />
                </div>
              );
            })}
            {/* Линии привязки */}
            {snapLines.x !== null && <div className="pointer-events-none absolute inset-y-0 w-px bg-warn" style={{ left: px(snapLines.x) }} />}
            {snapLines.y !== null && <div className="pointer-events-none absolute inset-x-0 h-px bg-warn" style={{ top: px(snapLines.y) }} />}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            Команд в примере
            <input
              type="number"
              min={1}
              max={40}
              value={sample}
              onChange={(e) => setSample(clamp(Number(e.target.value) || 1, 1, 40))}
              className="min-h-11 w-20 rounded-2xl border border-line bg-bg/60 px-3 text-white"
            />
          </label>
          {skipped.length > 0 ? (
            <span className="rounded-full border border-warn/40 bg-warn/10 px-3 py-1 text-warn">
              Не войдут места {skipped[0]}–{skipped[skipped.length - 1]}: в шаблоне {layout.rows.count} строк
            </span>
          ) : (
            <span className="text-muted">Все команды помещаются</span>
          )}
          <span className="ml-auto tabular-nums text-muted">
            {W}×{H}
          </span>
        </div>
      </div>

      <aside className="space-y-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
        <div className="space-y-3 rounded-card border border-line bg-card p-4">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Название шаблона</span>
            <input value={title} maxLength={60} onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }} className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-4 text-white" />
          </label>
          <button type="button" onClick={save} disabled={saving || !dirty} className={uiButtonClass('primary', 'w-full')}>
            {saving ? 'Сохраняем…' : dirty ? 'Сохранить' : 'Сохранено'}
          </button>
          {status && (
            <p role="status" className={`text-sm ${status.ok ? 'text-ok' : 'text-danger'}`}>
              {status.text}
            </p>
          )}
        </div>

        {layout.preset && (
          <div className="space-y-3 rounded-card border border-line bg-card p-4">
            <h3 className="font-bold">Стиль</h3>
            <select
              value={layout.preset.id}
              onChange={(e) => change((l) => (l.preset ? { ...l, preset: { ...l.preset, id: e.target.value as PresetId } } : l))}
              className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-3 text-white"
            >
              {PRESET_IDS.map((p) => (
                <option key={p} value={p}>
                  {PRESET_LABELS[p]}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-3 text-sm">
              Акцент
              <input type="color" value={layout.preset.accent} onChange={(e) => change((l) => (l.preset ? { ...l, preset: { ...l.preset, accent: e.target.value } } : l))} />
            </label>
          </div>
        )}

        <div className="space-y-3 rounded-card border border-line bg-card p-4 text-sm">
          <h3 className="font-bold">Строки</h3>
          <label className="flex items-center justify-between gap-2">
            Число строк
            <input
              type="number"
              min={1}
              max={40}
              value={layout.rows.count}
              onChange={(e) =>
                change((l) => {
                  const count = clamp(Number(e.target.value) || 1, 1, 40);
                  return { ...l, rows: { ...l.rows, count, offsets: l.rows.offsets ? evenOffsets(l.rows.top, l.rows.bottom, count) : null } };
                })
              }
              className="min-h-11 w-20 rounded-2xl border border-line bg-bg/60 px-3 text-white"
            />
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="h-5 w-5 accent-accent"
              checked={layout.rows.offsets !== null}
              onChange={(e) => change((l) => ({ ...l, rows: { ...l.rows, offsets: e.target.checked ? evenOffsets(l.rows.top, l.rows.bottom, l.rows.count) : null } }))}
            />
            Каждая строка вручную
          </label>
          <label className="flex items-center justify-between gap-2">
            Подсветить первые места
            <select
              value={layout.highlight.count}
              onChange={(e) => change((l) => ({ ...l, highlight: { ...l.highlight, count: Number(e.target.value) } }))}
              className="min-h-11 rounded-2xl border border-line bg-bg/60 px-3 text-white"
            >
              {[0, 1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'нет' : `топ-${n}`}
                </option>
              ))}
            </select>
          </label>
          {layout.highlight.count > 0 && (
            <label className="flex items-center gap-3">
              Цвет подсветки
              <input type="color" value={layout.highlight.color} onChange={(e) => change((l) => ({ ...l, highlight: { ...l.highlight, color: e.target.value } }))} />
            </label>
          )}
        </div>

        <div className="space-y-3 rounded-card border border-line bg-card p-4 text-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">Колонки</h3>
            <select
              aria-label="Добавить колонку"
              value=""
              onChange={(e) => {
                const field = e.target.value as TableField;
                if (!field) return;
                const id = newElementId();
                change((l) => ({
                  ...l,
                  columns: [...l.columns, { id, field, x: Math.round(W * 0.45), width: Math.round(W * 0.1), align: 'center', size: Math.round(H / 45), color: '#FFFFFF', weight: 700, font: 'inter', uppercase: false }],
                }));
                setSel({ kind: 'column', id });
              }}
              className="min-h-11 rounded-2xl border border-line bg-bg/60 px-3 text-white"
            >
              <option value="">+ Колонка</option>
              {TABLE_FIELDS.map((f) => (
                <option key={f} value={f}>
                  {FIELD_LABELS[f]}
                </option>
              ))}
            </select>
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {layout.columns.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setSel({ kind: 'column', id: c.id })}
                  className={`min-h-9 rounded-xl px-3 text-xs font-semibold ${sel?.kind === 'column' && sel.id === c.id ? 'bg-hi text-bg' : 'border border-line text-muted hover:text-white'}`}
                >
                  {FIELD_LABELS[c.field]}
                </button>
              </li>
            ))}
          </ul>
          {selectedColumn && (
            <ElementFields
              key={selectedColumn.id}
              el={selectedColumn}
              fonts={fontOptions}
              onChange={(patch) => change((l) => updateColumn(l, selectedColumn.id, patch))}
              onDelete={() => {
                change((l) => ({ ...l, columns: l.columns.filter((c) => c.id !== selectedColumn.id) }));
                setSel(null);
              }}
              extra={
                <label className="flex items-center justify-between gap-2">
                  Данные
                  <select
                    value={selectedColumn.field}
                    onChange={(e) => change((l) => updateColumn(l, selectedColumn.id, { field: e.target.value as TableField }))}
                    className="min-h-11 rounded-2xl border border-line bg-bg/60 px-3 text-white"
                  >
                    {TABLE_FIELDS.map((f) => (
                      <option key={f} value={f}>
                        {FIELD_LABELS[f]}
                      </option>
                    ))}
                  </select>
                </label>
              }
            />
          )}
        </div>

        <div className="space-y-3 rounded-card border border-line bg-card p-4 text-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">Тексты</h3>
            <select
              aria-label="Добавить текст"
              value=""
              onChange={(e) => {
                const key = e.target.value as TextKey;
                if (!key) return;
                const id = newElementId();
                change((l) => ({
                  ...l,
                  texts: [
                    ...l.texts,
                    { id, key, value: key === 'custom' ? 'Текст' : null, x: Math.round(W * 0.1), y: Math.round(H * 0.05), width: Math.round(W * 0.8), size: Math.round(H / 25), color: '#FFFFFF', weight: 900, font: 'inter', align: 'center', uppercase: true },
                  ],
                }));
                setSel({ kind: 'text', id });
              }}
              className="min-h-11 rounded-2xl border border-line bg-bg/60 px-3 text-white"
            >
              <option value="">+ Текст</option>
              {TEXT_KEYS.map((k) => (
                <option key={k} value={k}>
                  {TEXT_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {layout.texts.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setSel({ kind: 'text', id: t.id })}
                  className={`min-h-9 rounded-xl px-3 text-xs font-semibold ${sel?.kind === 'text' && sel.id === t.id ? 'bg-ok text-bg' : 'border border-line text-muted hover:text-white'}`}
                >
                  {TEXT_LABELS[t.key]}
                </button>
              </li>
            ))}
          </ul>
          {selectedText && (
            <ElementFields
              key={selectedText.id}
              el={selectedText}
              fonts={fontOptions}
              onChange={(patch) => change((l) => updateText(l, selectedText.id, patch))}
              onDelete={() => {
                change((l) => ({ ...l, texts: l.texts.filter((t) => t.id !== selectedText.id) }));
                setSel(null);
              }}
              extra={
                <>
                  <label className="block space-y-1">
                    <span>{selectedText.key === 'custom' ? 'Текст' : 'Свой вариант (пусто — подставится сам)'}</span>
                    <input
                      value={selectedText.value ?? ''}
                      maxLength={120}
                      onChange={(e) => change((l) => updateText(l, selectedText.id, { value: e.target.value || null }))}
                      className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-3 text-white"
                    />
                  </label>
                  <NumberField label="Y" value={selectedText.y} min={0} max={H} onChange={(v) => change((l) => updateText(l, selectedText.id, { y: v }))} />
                </>
              }
            />
          )}
        </div>
      </aside>
    </div>
  );
}

function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={Math.round(value)}
        onChange={(e) => onChange(clamp(Number(e.target.value) || 0, min, max))}
        className="min-h-11 w-24 rounded-2xl border border-line bg-bg/60 px-3 tabular-nums text-white"
      />
    </label>
  );
}

function ElementFields({
  el,
  fonts,
  onChange,
  onDelete,
  extra,
}: {
  el: TableColumn | TableText;
  fonts: FontOption[];
  onChange: (patch: Partial<TableColumn & TableText>) => void;
  onDelete: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="space-y-2 border-t border-line pt-3">
      {extra}
      <NumberField label="X" value={el.x} min={0} max={4096} onChange={(v) => onChange({ x: v })} />
      <NumberField label="Ширина" value={el.width} min={4} max={4096} onChange={(v) => onChange({ width: v })} />
      <NumberField label="Кегль (макс.)" value={el.size} min={6} max={300} onChange={(v) => onChange({ size: v })} />
      <label className="flex items-center justify-between gap-2">
        Шрифт
        <select value={el.font} onChange={(e) => onChange({ font: e.target.value })} className="min-h-11 max-w-[11rem] rounded-2xl border border-line bg-bg/60 px-3 text-white">
          {fonts.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-2">
        Насыщенность
        <select value={el.weight} onChange={(e) => onChange({ weight: Number(e.target.value) as 400 | 600 | 700 | 900 })} className="min-h-11 rounded-2xl border border-line bg-bg/60 px-3 text-white">
          <option value={400}>Обычный</option>
          <option value={600}>Полужирный</option>
          <option value={700}>Жирный</option>
          <option value={900}>Чёрный</option>
        </select>
      </label>
      <div className="flex items-center justify-between gap-2">
        Выравнивание
        <div className="flex gap-1" role="group" aria-label="Выравнивание">
          {(['left', 'center', 'right'] as const).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => onChange({ align: a })}
              aria-pressed={el.align === a}
              className={`min-h-9 rounded-xl px-2.5 text-xs ${el.align === a ? 'bg-accent text-white' : 'border border-line text-muted'}`}
            >
              {a === 'left' ? 'Слева' : a === 'center' ? 'Центр' : 'Справа'}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center justify-between gap-2">
        Цвет
        <input type="color" value={el.color} onChange={(e) => onChange({ color: e.target.value })} />
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="h-5 w-5 accent-accent" checked={el.uppercase} onChange={(e) => onChange({ uppercase: e.target.checked })} />
        ЗАГЛАВНЫМИ
      </label>
      <button type="button" onClick={onDelete} className={uiButtonClass('subtle', 'w-full text-danger')}>
        Удалить
      </button>
    </div>
  );
}
