'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Разделы турнира в панели. Вкладки, на которые нет прав, не показываются (права проверяет сервер). */
export function TournamentTabs({ tournamentId, showStaff, showPayments }: { tournamentId: string; showStaff: boolean; showPayments: boolean }) {
  const pathname = usePathname();
  const base = `/panel/tournaments/${tournamentId}`;
  const tabs = [
    { href: base, label: 'Обзор', active: pathname === base },
    { href: `${base}/stages`, label: 'Стадии и группы', active: pathname.startsWith(`${base}/stages`) || pathname.startsWith(`${base}/groups`) },
    { href: `${base}/points`, label: 'Очки', active: pathname.startsWith(`${base}/points`) },
    { href: `${base}/telegram`, label: 'Telegram', active: pathname.startsWith(`${base}/telegram`) },
    { href: `${base}/journal`, label: 'Журнал', active: pathname.startsWith(`${base}/journal`) },
    { href: `${base}/disputes`, label: 'Жалобы', active: pathname.startsWith(`${base}/disputes`) },
    { href: `${base}/broadcasts`, label: 'Рассылки', active: pathname.startsWith(`${base}/broadcasts`) },
    ...(showPayments ? [{ href: `${base}/payments`, label: 'Оплаты', active: pathname.startsWith(`${base}/payments`) }] : []),
    ...(showStaff ? [{ href: `${base}/staff`, label: 'Команда турнира', active: pathname.startsWith(`${base}/staff`) }] : []),
  ];
  return (
    <nav aria-label="Разделы турнира" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? 'page' : undefined}
          className={`min-h-11 shrink-0 rounded-2xl px-4 py-2.5 text-sm font-medium transition ${t.active ? 'bg-accent text-white' : 'border border-line text-muted hover:text-white'}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
