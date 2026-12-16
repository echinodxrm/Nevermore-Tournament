import type { ThemeId } from '@/features/appearance/theme.helpers';

/**
 * Сезонные украшения поверх фона: лёгкие частицы на чистом CSS (без скриптов и картинок).
 * Не перехватывают нажатия, скрыты от экранных дикторов; при «уменьшении движения» не показываются.
 */
const GLYPHS: Record<Exclude<ThemeId, 'default'>, JSX.Element> = {
  newyear: <circle cx="12" cy="12" r="5" fill="currentColor" />,
  valentine: <path d="M12 21s-7.5-4.6-9.6-9.3C.8 8 3.2 4 7 4c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.8 0 6.2 4 4.6 7.7C19.5 16.4 12 21 12 21z" fill="currentColor" />,
  nauryz: <path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" fill="currentColor" />,
  easter: <ellipse cx="12" cy="12" rx="5" ry="9" transform="rotate(35 12 12)" fill="currentColor" />,
  halloween: <path d="M12 9c1-2 2.6-3 4-3-.4 1 .1 2 1 2.4 1.2-.9 3-1 5-.4-1.6.9-2.4 2.4-2.4 4.4-1.3-.8-2.8-.8-4 .1-.6-1-1.8-1.6-3.6-1.6s-3 .6-3.6 1.6c-1.2-.9-2.7-.9-4-.1 0-2-.8-3.5-2.4-4.4 2-.6 3.8-.5 5 .4.9-.4 1.4-1.4 1-2.4 1.4 0 3 1 4 3z" fill="currentColor" />,
};

const TONE: Record<Exclude<ThemeId, 'default'>, string> = {
  newyear: 'text-white/70',
  valentine: 'text-accent-text/60',
  nauryz: 'text-gold/70',
  easter: 'text-accent-text/55',
  halloween: 'text-black/70',
};

const COUNT = 18;

export function SeasonDecor({ theme }: { theme: ThemeId }) {
  if (theme === 'default') return null;
  const glyph = GLYPHS[theme];
  return (
    <div aria-hidden className={`nm-decor pointer-events-none fixed inset-0 z-[1] overflow-hidden ${TONE[theme]}`} data-decor={theme}>
      {Array.from({ length: COUNT }, (_, i) => {
        // Детерминированный разброс: одинаково на сервере и в браузере
        const x = (i * 53 + 7) % 100;
        const size = 8 + ((i * 37) % 3) * 5;
        const delay = -((i * 1.7) % 14);
        const dur = 12 + ((i * 29) % 10);
        const sway = ((i % 2) * 2 - 1) * (10 + ((i * 13) % 20));
        return (
          <svg
            key={i}
            viewBox="0 0 24 24"
            className="nm-decor-p absolute -top-8"
            style={{ left: `${x}%`, width: size, height: size, animationDelay: `${delay}s`, animationDuration: `${dur}s`, ['--sway' as string]: `${sway}px` }}
          >
            {glyph}
          </svg>
        );
      })}
    </div>
  );
}
