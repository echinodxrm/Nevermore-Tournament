import Link from 'next/link';
import { getAdventFab } from '@/features/advent/advent.service';

/**
 * Плавающая иконка адвента в углу публичных страниц. Видна, пока идёт сезон (и неделю до/после).
 * На телефоне стоит над нижним меню.
 */
export async function AdventFab() {
  const fab = await getAdventFab();
  if (!fab) return null;
  const running = fab.today >= 1 && fab.today <= fab.daysCount;
  const label = running ? `День ${fab.today}` : fab.today < 1 ? `Через ${1 - fab.today} дн.` : 'Итоги';
  return (
    <Link
      href="/advent"
      aria-label={`${fab.title}: ${label}`}
      className="group fixed bottom-[calc(5rem+var(--safe-bottom))] right-4 z-40 flex items-center gap-2 rounded-full border border-accent/50 bg-card/95 py-1.5 pl-1.5 pr-4 shadow-glow backdrop-blur transition-colors hover:border-accent md:bottom-6 md:right-6"
    >
      <span aria-hidden className="relative flex h-10 w-10 items-center justify-center rounded-full bg-accent text-xl">
        🎁
        {running && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-pulse-dot rounded-full border-2 border-card bg-warn" />}
      </span>
      <span className="text-sm font-bold leading-tight">
        Адвент
        <span className="block text-xs font-medium text-muted">{label}</span>
      </span>
    </Link>
  );
}
