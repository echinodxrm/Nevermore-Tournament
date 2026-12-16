'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Wordmark } from '@/components/brand/Wordmark';
import { NavIcon } from '@/components/layout/NavIcon';
import { isNavActive, siteConfig, type NavItem } from '@/config/nevermore.site-config';
import { logoutAction } from '@/features/auth/auth.actions';

function SideLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isNavActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={`group relative flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200 ${
        active ? 'bg-white/[0.06] text-white' : 'text-muted hover:bg-white/[0.03] hover:text-white'
      }`}
    >
      <span aria-hidden className={`absolute -left-5 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent transition-all duration-300 ${active ? 'opacity-100' : 'opacity-0'}`} />
      <span className={active ? 'text-accent-text' : 'transition-colors group-hover:text-white'}>
        <NavIcon name={item.icon} />
      </span>
      {item.label}
    </Link>
  );
}

export function PanelSidebar({ accountMenu, userLabel, roleLabel }: { accountMenu: NavItem[]; userLabel: string; roleLabel: string }) {
  const pathname = usePathname();
  return (
    <aside className="hidden w-64 shrink-0 flex-col gap-6 overflow-y-auto border-r border-white/[0.06] bg-black/20 p-5 md:sticky md:top-0 md:flex md:h-screen">
      <Link href="/panel" aria-label="Панель — главная" className="px-1">
        <Wordmark size={30} sub="Панель турниров" />
      </Link>
      <nav aria-label="Разделы панели" className="flex flex-col gap-0.5">
        {siteConfig.panelMenu.map((item) => (
          <SideLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
      <nav aria-label="Настройки и аккаунт" className="flex flex-col gap-0.5">
        <div className="px-3 pb-1.5 text-xs font-medium text-muted/80">Настройки</div>
        {accountMenu.map((item) => (
          <SideLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
      <div className="mt-auto flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3">
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-deep font-display text-lg font-black">
          {userLabel.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{userLabel}</div>
          <div className="text-xs text-muted">{roleLabel}</div>
        </div>
        <form action={logoutAction}>
          <button
            type="submit"
            aria-label="Выйти"
            title="Выйти"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-white/[0.06] hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
              <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" />
            </svg>
          </button>
        </form>
      </div>
    </aside>
  );
}
