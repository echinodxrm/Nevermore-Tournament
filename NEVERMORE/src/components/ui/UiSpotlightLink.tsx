'use client';

import Link from 'next/link';
import type { PointerEvent, ReactNode } from 'react';

/**
 * Ссылка-карточка со светом под курсором (класс .nm-spotlight в globals.css).
 * На сенсорных экранах эффекта нет — ничего не мешает прокрутке.
 */
export function UiSpotlightLink({ href, className = '', children }: { href: string; className?: string; children: ReactNode }) {
  const onMove = (e: PointerEvent<HTMLAnchorElement>) => {
    if (e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  return (
    <Link href={href} onPointerMove={onMove} className={`nm-spotlight ${className}`}>
      {children}
    </Link>
  );
}
