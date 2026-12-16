import { PublicTopHeader } from '@/components/layout/PublicTopHeader';
import { PublicBottomNav } from '@/components/layout/PublicBottomNav';
import { AdventFab } from '@/components/advent/AdventFab';
import { PublicFooter } from '@/components/layout/PublicFooter';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  const locale = getLocale();
  const d = getDict();
  return (
    <>
      <PublicTopHeader nav={d.nav} locale={locale} languageLabel={d.footer.language} />
      <main id="main" className="mx-auto max-w-6xl px-4 pt-4 md:pt-8">
        {children}
      </main>
      <div className="nm-pb-safe md:pb-0">
        <PublicFooter />
      </div>
      <AdventFab />
      <PublicBottomNav nav={d.nav} />
    </>
  );
}
