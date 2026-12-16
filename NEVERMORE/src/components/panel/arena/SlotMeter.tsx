/**
 * Заполненность группы ячейками — по одной на слот: подтвердившие — зелёные, занятые — красные,
 * перевес сверх вместимости — золотые, свободные — тусклые. Ячейки загораются по очереди
 * при появлении (--i — порядковый номер строки). Для больших групп (>40) — сплошная полоса.
 */
export function SlotMeter({ capacity, filled, confirmed, index = 0, size = 'md' }: { capacity: number; filled: number; confirmed: number; index?: number; size?: 'sm' | 'md' }) {
  const total = Math.max(capacity, filled);
  const label = `${filled} из ${capacity} мест занято${filled > capacity ? `, перевес ${filled - capacity}` : ''}, подтвердили ${confirmed}`;
  const h = size === 'sm' ? 'h-2' : 'h-2.5';
  if (total > 40) {
    const pct = (n: number) => `${Math.min(100, (n / total) * 100)}%`;
    return (
      <div role="img" aria-label={label} className={`relative ${h} w-full overflow-hidden rounded-full bg-white/[0.07]`}>
        <div className="nm-fill absolute inset-y-0 left-0 rounded-full bg-accent" style={{ ['--w' as string]: pct(filled), ['--i' as string]: index }} />
        <div className="nm-fill absolute inset-y-0 left-0 rounded-full bg-ok" style={{ ['--w' as string]: pct(confirmed), ['--i' as string]: index }} />
      </div>
    );
  }
  return (
    <div role="img" aria-label={label} className="flex w-full gap-[3px]" style={{ ['--i' as string]: index }}>
      {Array.from({ length: total }, (_, c) => {
        const tone = c >= capacity ? 'bg-gold' : c < confirmed ? 'bg-ok' : c < filled ? 'bg-accent' : 'bg-white/[0.08]';
        return <span key={c} aria-hidden className={`nm-cell ${h} min-w-0 flex-1 rounded-[2px] ${tone}`} style={{ ['--c' as string]: c }} />;
      })}
    </div>
  );
}
