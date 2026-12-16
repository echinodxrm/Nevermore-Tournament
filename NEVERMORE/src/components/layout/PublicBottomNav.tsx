'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isNavActive, publicNavLabel, siteConfig } from '@/config/nevermore.site-config';
import type { Dict } from '@/lib/i18n/dictionaries';
import { NavIcon } from '@/components/layout/NavIcon';

export function PublicBottomNav({ nav }: { nav: Dict['nav'] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={nav.main} className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.06] bg-bg/85 pb-[var(--safe-bottom)] backdrop-blur-xl md:hidden">
      <div className="flex px-2">
        {siteConfig.publicMobileMenu.map((item) => {
          const active = isNavActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[58px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${active ? 'text-white' : 'text-muted'}`}
            >
              <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-all duration-300 ${active ? 'bg-accent/20 text-accent-text' : ''}`}>
                <NavIcon name={item.icon} />
              </span>
              {publicNavLabel(item.href, nav)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
