'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isNavActive, siteConfig } from '@/config/nevermore.site-config';

/** Телефон: «Расписание» и «Команды» живут подвкладками «Турниров». На десктопе скрыто — там боковая панель. */
export function PanelTournamentsSubnav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Подразделы турниров" className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:hidden">
      {siteConfig.panelTournamentsSubmenu.map((item) => {
        const active = isNavActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`min-h-10 shrink-0 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${active ? 'bg-white/[0.08] text-white ring-1 ring-inset ring-white/10' : 'text-muted hover:text-white'}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
