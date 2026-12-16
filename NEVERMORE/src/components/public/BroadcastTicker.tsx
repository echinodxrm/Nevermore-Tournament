import Link from 'next/link';
import { getDict } from '@/lib/i18n/i18n.server';

export type TickerItem = { key: string; label: string; text: string; href: string; tone: 'live' | 'open' | 'soon' | 'news' };

const TONE: Record<TickerItem['tone'], string> = {
  live: 'bg-accent text-white',
  open: 'bg-ok/15 text-ok ring-1 ring-inset ring-ok/30',
  soon: 'bg-white/[0.08] text-white ring-1 ring-inset ring-white/15',
  news: 'bg-gold/15 text-gold ring-1 ring-inset ring-gold/30',
};

/**
 * Бегущая строка, как в эфире: что идёт, где открыта регистрация, ближайшие игры, свежие новости.
 * Лента продублирована для бесшовного круга; наведение останавливает. При «уменьшить движение» —
 * обычная горизонтальная прокрутка.
 */
export function BroadcastTicker({ items }: { items: TickerItem[] }) {
  if (items.length === 0) return null;
  const row = (copy: number) =>
    items.map((it) => (
      <li key={`${copy}-${it.key}`} className="flex shrink-0 items-center gap-3 pr-10" aria-hidden={copy === 1 || undefined}>
        <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${TONE[it.tone]}`}>{it.label}</span>
        <Link href={it.href} tabIndex={copy === 1 ? -1 : undefined} className="whitespace-nowrap text-sm font-medium text-white/85 transition-colors hover:text-white">
          {it.text}
        </Link>
        <span aria-hidden className="text-white/20">
          ◆
        </span>
      </li>
    ));
  return (
    <section aria-label={getDict().home.ticker} className="group relative -mx-4 overflow-hidden border-y border-white/[0.06] bg-black/30 py-3 md:mx-0 md:rounded-2xl md:border">
      <div className="nm-fade-x overflow-hidden motion-reduce:overflow-x-auto">
        <ul
          className="flex w-max animate-marquee group-hover:[animation-play-state:paused] motion-reduce:animate-none"
          style={{ ['--nm-marquee' as string]: `${Math.max(24, items.length * 7)}s` }}
        >
          {row(0)}
          {row(1)}
        </ul>
      </div>
    </section>
  );
}
