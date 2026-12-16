import type { Metadata } from 'next';
import { NewsCard } from '@/components/news/NewsCard';
import { StateEmpty } from '@/components/states/StateEmpty';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { listPublicNews } from '@/features/news/news.service';
import { getDict } from '@/lib/i18n/i18n.server';

export const dynamic = 'force-dynamic';
export function generateMetadata(): Metadata {
  const t = getDict().news;
  return { title: t.title, description: t.metaDescription };
}

export default async function NewsPage() {
  const news = await listPublicNews({ limit: 40 });
  const [first, ...rest] = news;
  const t = getDict().news;
  return (
    <div className="space-y-8">
      <UiPageHeader title={t.title} hint={t.hint} />
      {!first ? (
        <StateEmpty title={t.empty} hint={t.emptyHint} />
      ) : (
        <>
          <NewsCard news={first} feature />
          {rest.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rest.map((n) => (
                <NewsCard key={n.slug} news={n} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
