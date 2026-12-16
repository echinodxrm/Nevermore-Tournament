/**
 * Заполненность слотов. До 40 мест — по сегменту на слот (видно «сколько осталось», как в лобби),
 * больше — сплошная полоса. Перевес (19/18) подсвечивается предупреждением.
 */
import { getDict } from '@/lib/i18n/i18n.server';

export function SlotGauge({ filled, capacity, label }: { filled: number; capacity: number; label?: string }) {
  if (capacity <= 0) return null;
  const over = filled > capacity;
  const left = Math.max(capacity - filled, 0);
  const g = getDict().gauge;
  const text = label ?? (over ? g.over(filled, capacity) : left === 0 ? g.full(filled, capacity) : g.free(left, capacity));
  const fill = over ? 'bg-warn' : left === 0 ? 'bg-white/70' : 'bg-gradient-to-t from-accent to-accent-strong';
  return (
    <div className="space-y-1.5">
      <div role="img" aria-label={text} className="flex h-2 gap-[2px]">
        {capacity <= 40 ? (
          Array.from({ length: capacity }, (_, i) => <span key={i} className={`h-full flex-1 rounded-[2px] ${i < filled ? fill : 'bg-white/[0.07]'}`} />)
        ) : (
          <span className="relative h-full flex-1 overflow-hidden rounded-full bg-white/[0.07]">
            <span className={`absolute inset-y-0 left-0 rounded-full ${fill}`} style={{ width: `${Math.min(100, (filled / capacity) * 100)}%` }} />
          </span>
        )}
      </div>
      <div className={`text-xs tabular-nums ${over ? 'text-warn' : left === 0 ? 'text-white/80' : 'text-muted'}`}>{text}</div>
    </div>
  );
}
