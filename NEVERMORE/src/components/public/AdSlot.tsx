import { adsForSlot } from '@/features/ads/ads.service';
import type { AdSlot as Slot } from '@/features/ads/ads.helpers';

/**
 * Рекламное место (настраивает владелец в «Реклама»). Пусто — ничего не рисуем.
 * Ссылка ведёт через /go/ad/<id>: там счётчик и проверка https.
 */
export async function AdSlot({ slot, className = '' }: { slot: Slot; className?: string }) {
  const ads = await adsForSlot(slot, slot === 'home_top' ? 1 : 2);
  if (!ads.length) return null;
  return (
    <aside aria-label="Реклама" className={`space-y-3 ${className}`}>
      {ads.map((a) => (
        <a
          key={a.id}
          href={a.href}
          target="_blank"
          rel="noopener sponsored"
          className="group relative block overflow-hidden rounded-[20px] border border-gold/30 bg-card shadow-card transition-colors hover:border-gold/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
        >
          {a.imageUrl ? (
            <img src={a.imageUrl} alt={a.title} loading="lazy" className="max-h-56 w-full object-cover" />
          ) : null}
          <div className={`flex items-center gap-3 px-4 py-3 ${a.imageUrl ? 'absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent pt-10' : ''}`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{a.title}</span>
              {a.subtitle && <span className="block truncate text-sm text-white/75">{a.subtitle}</span>}
            </span>
            <span className="shrink-0 rounded-md bg-black/40 px-1.5 py-0.5 text-[11px] text-white/70">Реклама</span>
          </div>
        </a>
      ))}
    </aside>
  );
}
