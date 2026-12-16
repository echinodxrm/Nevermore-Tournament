import { TimezonePicker } from '@/components/layout/TimezonePicker';
import Link from 'next/link';
import { Wordmark } from '@/components/brand/Wordmark';
import { publicNavLabel, siteConfig } from '@/config/nevermore.site-config';
import { LanguageSwitch } from '@/components/layout/LanguageSwitch';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';

export function PublicFooter() {
  const d = getDict();
  return (
    <footer className="relative mt-16 border-t border-white/[0.06]">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-3">
          <Wordmark size={28} />
          <p className="max-w-xs text-sm leading-relaxed text-muted">{d.footer.about}</p>
          <LanguageSwitch locale={getLocale()} label={d.footer.language} />
          <TimezonePicker />
        </div>
        <nav aria-label={d.footer.viewers} className="space-y-2 text-sm">
          <div className="font-semibold text-white">{d.footer.viewers}</div>
          {siteConfig.publicMenu.map((item) => (
            <Link key={item.href} href={item.href} className="block text-muted transition-colors hover:text-white">
              {publicNavLabel(item.href, d.nav)}
            </Link>
          ))}
          <Link href="/community" className="block text-muted transition-colors hover:text-white">
            {d.community.nav}
          </Link>
        </nav>
        <div className="space-y-2 text-sm">
          <div className="font-semibold text-white">{d.footer.organizers}</div>
          <Link href="/organizers" className="block text-muted transition-colors hover:text-white">
            {d.footer.features}
          </Link>
          <Link href="/panel" className="block text-muted transition-colors hover:text-white">
            {d.footer.panel}
          </Link>
          <Link href="/advent" className="block text-muted transition-colors hover:text-white">
            {d.footer.advent}
          </Link>
        </div>
      </div>
    </footer>
  );
}
