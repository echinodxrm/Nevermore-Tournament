'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Wordmark } from '@/components/brand/Wordmark';
import { uiButtonClass } from '@/components/ui/UiButton';
import { isNavActive, publicNavLabel, siteConfig } from '@/config/nevermore.site-config';
import { LanguageSwitch } from '@/components/layout/LanguageSwitch';
import type { Dict, Locale } from '@/lib/i18n/dictionaries';

/** Шапка: прозрачная вверху страницы, «стекло» с границей после прокрутки. */
export function PublicTopHeader({ nav, locale, languageLabel }: { nav: Dict['nav']; locale: Locale; languageLabel: string }) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <header
      className={`sticky top-0 z-30 pt-[var(--safe-top)] transition-[background-color,border-color,backdrop-filter] duration-300 ${
        scrolled ? 'border-b border-white/[0.06] bg-bg/75 backdrop-blur-xl' : 'border-b border-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4">
        <Link href="/" aria-label={nav.toHome}>
          <Wordmark size={32} />
        </Link>
        <nav aria-label={nav.main} className="hidden items-center gap-1 md:flex">
          {siteConfig.publicMenu.map((item) => {
            const active = isNavActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? 'text-white' : 'text-muted hover:text-white'}`}
              >
                {publicNavLabel(item.href, nav)}
                <span
                  aria-hidden
                  className={`absolute inset-x-3 -bottom-[13px] h-[2px] rounded-full bg-accent transition-all duration-300 ${active ? 'opacity-100' : 'scale-x-0 opacity-0'}`}
                />
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden md:inline-flex">
            <LanguageSwitch locale={locale} label={languageLabel} />
          </span>
          <Link href="/organizers" className={uiButtonClass('ghost', 'min-h-10 px-3 text-xs md:text-sm')}>
            {nav.organizers}
          </Link>
        </div>
      </div>
    </header>
  );
}
