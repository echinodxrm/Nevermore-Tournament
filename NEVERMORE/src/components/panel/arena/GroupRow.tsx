import Link from 'next/link';
import { SlotMeter } from '@/components/panel/arena/SlotMeter';
import { GroupStatusGlyph } from '@/components/panel/arena/StatusGlyph';
import type { GroupStatus } from '@/features/stages/stages.types';

/** Строка группы: миниатюра обложки с буквой группы, время, ячейки слотов, статус. */
export function GroupRow({
  href,
  name,
  when,
  status,
  capacity,
  filled,
  confirmed,
  cover,
  index,
}: {
  href: string;
  name: string;
  when: string;
  status: GroupStatus;
  capacity: number;
  filled: number;
  confirmed: number;
  cover: string | null;
  index: number;
}) {
  const short = name.replace(/^(группа|group)\s+/i, '').slice(0, 3);
  const over = filled > capacity;
  return (
    <li className="nm-row-in" style={{ ['--i' as string]: index }}>
      <Link href={href} className="group flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-raised">
          {cover && <img src={cover} alt="" aria-hidden loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-70" />}
          <span aria-hidden className="absolute inset-0 bg-gradient-to-br from-black/10 to-black/70" />
          <span className="absolute inset-0 grid place-items-center font-display text-xl font-black tracking-tight text-white drop-shadow">{short}</span>
        </span>
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate font-bold">{name}</span>
            <span className={`shrink-0 font-display text-lg font-extrabold tabular-nums ${over ? 'text-gold' : filled >= capacity ? 'text-ok' : 'text-white'}`}>
              {filled}
              <span className="text-muted">/{capacity}</span>
            </span>
          </span>
          <span className="block text-xs tabular-nums text-muted">{when}</span>
          <SlotMeter capacity={capacity} filled={filled} confirmed={confirmed} index={index} size="sm" />
        </span>
        <GroupStatusGlyph status={status} />
      </Link>
    </li>
  );
}
