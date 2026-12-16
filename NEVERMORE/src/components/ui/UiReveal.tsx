'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Анимации внутри стоят на паузе, пока блок не появится на экране: демо ниже первого экрана
 * проигрываются, когда до них долистали, а не впустую при загрузке. Без JS (noscript-стиль
 * в globals) и при «уменьшить движение» всё сразу видно.
 */
export function UiReveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) return setShown(true);
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`${shown ? '' : 'nm-paused'} ${className}`}>
      {children}
    </div>
  );
}
