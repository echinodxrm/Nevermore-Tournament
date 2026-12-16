import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NewsBody } from '@/components/news/NewsBody';
import { NewsCard } from '@/components/news/NewsCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { uiButtonClass } from '@/components/ui/UiButton';
import { getPublicNews, listPublicNews } from '@/features/news/news.service';
import { readingMinutes } from '@/features/news/news-body.parser';
import { getDict } from '@/lib/i18n/i18n.server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const n = await getPublicNews(params.slug);
  if (!n) return { title: getDict().news.notFound };
  return {
    title: n.title,
    description: n.lead || undefined,
    openGraph: { type: 'article', title: n.title, description: n.lead || undefined, ...(n.coverUrl ? { images: [{ url: n.coverUrl }] } : {}) },
  };
}

export default async function NewsArticlePage({ params }: { params: { slug: string } }) {
  const n = await getPublicNews(params.slug);
  if (!n) notFound();
  const more = (await listPublicNews({ limit: 4 })).filter((x) => x.slug !== n.slug).slice(0, 3);
  const d = getDict();
  const date = new Date(n.publishedAt).toLocaleDateString(d.intl, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' });
  return (
    <article className="space-y-12">
      <header className="nm-edge relative isolate flex min-h-[320px] flex-col justify-end overflow-hidden rounded-[28px] p-6 shadow-lift md:min-h-[440px] md:p-10">
        {n.coverUrl ? (
          <img src={n.coverUrl} alt="" className="absolute inset-0 -z-10 h-full w-full animate-fade-in object-cover" />
        ) : (
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-accent-deep via-[#1c080c] to-bg" />
        )}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-bg via-bg/70 to-bg/5" />
        <div className="flex animate-rise flex-wrap items-center gap-2 text-sm text-white/75">
          {n.pinned && <UiBadge tone="gold">{d.news.pinned}</UiBadge>}
          <time dateTime={n.publishedAt}>{date}</time>
          <span>{d.news.readMinutes(readingMinutes(n.body))}</span>
        </div>
        <h1 className="mt-3 max-w-4xl animate-rise font-display text-display-lg font-black [animation-delay:80ms]">{n.title}</h1>
        {n.lead && <p className="mt-4 max-w-2xl animate-rise text-lg leading-relaxed text-white/80 [animation-delay:160ms]">{n.lead}</p>}
      </header>

      <div className="mx-auto grid max-w-5xl gap-10 lg:grid-cols-[1fr_260px]">
        <div className="min-w-0 max-w-[68ch]">{n.body.trim() ? <NewsBody source={n.body} /> : null}</div>
        {n.tournament && (
          <aside className="lg:pt-1">
            <div className="nm-edge sticky top-24 space-y-3 rounded-card p-5">
              <div className="text-sm text-muted">{d.news.tournament}</div>
              <div className="font-display text-2xl font-extrabold leading-tight">{n.tournament.title}</div>
              <Link href={`/events/${n.tournament.slug}`} className={uiButtonClass('primary', 'w-full')}>
                {d.news.groupsAndTables}
              </Link>
            </div>
          </aside>
        )}
      </div>

      {more.length > 0 && (
        <section className="space-y-5 border-t border-white/[0.06] pt-10">
          <h2 className="nm-h2">{d.news.more}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {more.map((m) => (
              <NewsCard key={m.slug} news={m} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
