'use client';

import { useEffect, useRef, useState } from 'react';
import { diffRows, formatPoints, OVERLAY_POLL_MS, type OverlayData, type OverlayOptions, type OverlayRow, type RowChange } from '@/features/overlay/overlay-view.helpers';

/**
 * Оверлей для OBS (Browser Source): прозрачный фон, крупные цифры, обновление каждые 15 с.
 * Изменение очков подсвечивает строку, смена места — стрелкой. Если запрос не прошёл,
 * остаётся последняя таблица: на трансляции лучше чуть устаревшие данные, чем пустота.
 */
export function OverlayBoard({ groupId, initial, options }: { groupId: string; initial: OverlayData; options: OverlayOptions }) {
  const [data, setData] = useState(initial);
  const [changes, setChanges] = useState<Map<string, RowChange>>(new Map());
  const [tick, setTick] = useState(0);
  const prev = useRef<OverlayRow[]>(initial.rows);

  useEffect(() => {
    let stopped = false;
    let clear: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const res = await fetch(`/api/public/overlay/${groupId}`, { cache: 'no-store' });
        if (!res.ok) return;
        const next = (await res.json()) as OverlayData;
        if (stopped) return;
        const diff = diffRows(prev.current, next.rows);
        prev.current = next.rows;
        setData(next);
        if (diff.size > 0) {
          setChanges(diff);
          setTick((t) => t + 1);
          if (clear) clearTimeout(clear);
          clear = setTimeout(() => setChanges(new Map()), 6500);
        }
      } catch {
        // сеть пропала — держим последнюю таблицу
      }
    }
    const id = setInterval(poll, OVERLAY_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
      if (clear) clearTimeout(clear);
    };
  }, [groupId]);

  const rows = data.rows.slice(0, options.rows);
  const progress = data.gamesTotal > 0 ? `Игра ${Math.min(data.gamesPublished, data.gamesTotal)} из ${data.gamesTotal}` : `Игр: ${data.gamesPublished}`;

  if (options.view === 'ticker') return <Ticker data={data} rows={rows} progress={progress} />;

  const wide = options.view === 'top';
  return (
    <div className={`font-sans text-white ${wide ? 'w-[560px]' : 'w-[420px]'}`}>
      {options.title && (
        <header className="flex items-stretch overflow-hidden rounded-t-xl bg-[#09070A]/90">
          <span aria-hidden className="w-1.5 bg-accent" />
          <div className="min-w-0 flex-1 px-4 py-3">
            <div className="truncate text-xs font-medium text-white/60">
              {data.tournament.title} · {data.stage.name}
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="truncate font-display text-3xl font-extrabold leading-none tracking-tight">{data.group.name}</div>
              <div className="shrink-0 font-display text-lg font-bold leading-none text-accent-text">{progress}</div>
            </div>
          </div>
        </header>
      )}
      <div className={`overflow-hidden bg-[#09070A]/[0.82] ${options.title ? 'rounded-b-xl' : 'rounded-xl'}`}>
        <div className="grid grid-cols-[2.5rem_1fr_2.75rem_2.75rem_3.75rem] items-center gap-2 border-b border-white/10 px-3 py-1.5 text-[11px] font-semibold text-white/50">
          <span className="text-center">#</span>
          <span>Команда</span>
          <span className="text-center" title="Топ-1">🍗</span>
          <span className="text-center">Килл.</span>
          <span className="text-right">Очки</span>
        </div>
        <ol>
          {rows.map((r) => (
            // Новый key перезапускает анимацию строки, у которой что-то изменилось
            <Row key={changes.has(r.teamId) ? `${r.teamId}-${tick}` : r.teamId} row={r} change={changes.get(r.teamId)} showLogo={options.showLogos} wide={wide} />
          ))}
        </ol>
        {rows.length === 0 && <div className="px-4 py-6 text-center text-sm text-white/60">В группе пока нет команд</div>}
      </div>
    </div>
  );
}

function rankClass(rank: number): string {
  if (rank === 1) return 'bg-gold text-[#1A1206]';
  if (rank <= 3) return 'bg-white/15 text-white';
  return 'text-white/70';
}

function Row({ row, change, showLogo, wide }: { row: OverlayRow; change: RowChange | undefined; showLogo: boolean; wide: boolean }) {
  return (
    <li
      className={`grid grid-cols-[2.5rem_1fr_2.75rem_2.75rem_3.75rem] items-center gap-2 border-b border-white/[0.06] px-3 last:border-0 ${wide ? 'py-2.5' : 'py-1.5'} ${change?.totalChanged ? 'nm-ov-flash' : ''}`}
    >
      <span className={`relative mx-auto flex h-7 w-8 items-center justify-center rounded-md font-display text-xl font-extrabold leading-none ${rankClass(row.rank)}`}>
        {row.rank}
        {change && change.delta !== 0 && (
          <span
            aria-hidden
            className={`nm-ov-arrow absolute -right-3 text-[10px] font-bold ${change.delta > 0 ? 'text-ok' : 'text-accent-strong'}`}
            style={{ ['--from' as string]: change.delta > 0 ? '6px' : '-6px' }}
          >
            {change.delta > 0 ? '▲' : '▼'}
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-2">
        {showLogo &&
          (row.logoUrl ? (
            <img src={row.logoUrl} alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-md object-cover" />
          ) : (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/10 text-[10px] font-bold text-white/70">{row.tag.slice(0, 3)}</span>
          ))}
        <span className={`truncate font-semibold ${wide ? 'text-lg' : 'text-[15px]'}`}>{row.name}</span>
      </span>
      <span className={`text-center font-display text-lg font-bold ${row.wwcd > 0 ? 'text-gold' : 'text-white/30'}`}>{row.wwcd}</span>
      <span className="text-center font-display text-lg font-bold text-white/80">{row.kills}</span>
      <span className="text-right font-display text-2xl font-extrabold leading-none">{formatPoints(row.total)}</span>
    </li>
  );
}

function Ticker({ data, rows, progress }: { data: OverlayData; rows: OverlayRow[]; progress: string }) {
  const items = rows.map((r) => (
    <span key={r.teamId} className="flex shrink-0 items-baseline gap-2 pr-8">
      <span className={`font-display text-xl font-extrabold ${r.rank === 1 ? 'text-gold' : 'text-white/60'}`}>{r.rank}</span>
      <span className="text-base font-semibold">{r.name}</span>
      <span className="font-display text-xl font-extrabold text-accent-text">{formatPoints(r.total)}</span>
    </span>
  ));
  // Лента прокручивается на половину длины: содержимое повторено дважды, шов не виден
  const duration = Math.max(20, rows.length * 4);
  return (
    <div className="flex w-screen items-stretch overflow-hidden bg-[#09070A]/[0.88] font-sans text-white">
      <div className="flex shrink-0 flex-col justify-center bg-accent px-4 py-2">
        <span className="font-display text-xl font-extrabold leading-none">{data.group.name}</span>
        <span className="text-[11px] font-medium text-white/80">{progress}</span>
      </div>
      <div className="nm-fade-x flex min-w-0 flex-1 items-center overflow-hidden py-2">
        <div className="flex animate-marquee items-center pl-6" style={{ ['--nm-marquee' as string]: `${duration}s` }}>
          {items}
          {items.map((el) => (
            <span key={`dup-${el.key}`} className="flex shrink-0" aria-hidden>
              {el}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
