'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NavIcon } from '@/components/layout/NavIcon';
import { isNavActive, siteConfig } from '@/config/nevermore.site-config';

export function PanelBottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Разделы панели" className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.06] bg-bg/85 pb-[var(--safe-bottom)] backdrop-blur-xl md:hidden">
      <div className="flex">
        {siteConfig.panelMobileMenu.map((item) => {
          const active = isNavActive(pathname, item.href, true);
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
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
