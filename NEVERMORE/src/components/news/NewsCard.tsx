import { UiSpotlightLink } from '@/components/ui/UiSpotlightLink';
import { getDict } from '@/lib/i18n/i18n.server';
import { UiBadge } from '@/components/ui/UiBadge';
import { BrandGlow } from '@/components/brand/BrandGlow';
import type { PublicNews } from '@/features/news/news.service';

const date = (iso: string) => new Date(iso).toLocaleDateString(getDict().intl, { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });

/** Карточка новости. feature — крупная (первая в ленте): обложка на всю карточку, текст поверх. */
export function NewsCard({ news: n, feature = false }: { news: PublicNews; feature?: boolean }) {
  if (feature) {
    return (
      <UiSpotlightLink href={`/news/${n.slug}`} className="group nm-edge relative isolate flex min-h-[340px] flex-col justify-end overflow-hidden rounded-[24px] p-6 shadow-lift md:min-h-[400px] md:p-8">
        {n.coverUrl ? (
          <img src={n.coverUrl} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover transition duration-700 group-hover:scale-[1.03]" />
        ) : (
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-accent-deep via-[#1c080c] to-bg">
            <div aria-hidden className="absolute inset-0 opacity-40 [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:32px_32px] [mask-image:linear-gradient(to_bottom,#000,transparent)]" />
            <BrandGlow size={260} rotate={8} className="absolute -right-8 -top-10 opacity-35" />
          </div>
        )}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-bg via-bg/75 to-transparent" />
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
          {n.pinned && <UiBadge tone="gold">{getDict().news.pinned}</UiBadge>}
          {n.tournament && <UiBadge tone="muted">{n.tournament.title}</UiBadge>}
          <span>{date(n.publishedAt)}</span>
        </div>
        <h3 className="mt-3 max-w-3xl font-display text-display-md font-black leading-[0.95] transition-colors group-hover:text-white">{n.title}</h3>
        {n.lead && <p className="mt-3 line-clamp-2 max-w-2xl text-base leading-relaxed text-white/75">{n.lead}</p>}
      </UiSpotlightLink>
    );
  }
  return (
    <UiSpotlightLink href={`/news/${n.slug}`} className="group nm-edge flex flex-col overflow-hidden rounded-card shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-lift">
      <div className="relative aspect-[16/9] overflow-hidden bg-gradient-to-br from-accent-deep via-[#1c080c] to-bg">
        {n.coverUrl ? (
          <img src={n.coverUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]" />
        ) : (
          <>
            <div aria-hidden className="absolute inset-0 opacity-40 [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:32px_32px] [mask-image:linear-gradient(to_bottom,#000,transparent)]" />
            <BrandGlow size={110} className="absolute -bottom-6 right-3 opacity-45 transition duration-500 group-hover:-translate-y-1" />
          </>
        )}
        {n.pinned && (
          <span className="absolute left-3 top-3">
            <UiBadge tone="gold">{getDict().news.pinned}</UiBadge>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap gap-x-3 text-xs text-muted">
          <span>{date(n.publishedAt)}</span>
          {n.tournament && <span className="truncate">{n.tournament.title}</span>}
        </div>
        <h3 className="line-clamp-2 font-display text-[1.4rem] font-extrabold leading-[1.05]">{n.title}</h3>
        {n.lead && <p className="line-clamp-2 text-sm leading-relaxed text-muted">{n.lead}</p>}
      </div>
    </UiSpotlightLink>
  );
}
