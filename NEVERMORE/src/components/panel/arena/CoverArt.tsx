import type { ReactNode } from 'react';

/**
 * Обложка стадии / турнира / группы: картинка из библиотеки «Шапок» с медленным дрейфом,
 * затемнение снизу под текст. Без картинки — фирменный фон: сетка арены и плавающий красный свет.
 */
export function CoverArt({ src, className = '', children, shade = 'strong' }: { src: string | null; className?: string; children?: ReactNode; shade?: 'strong' | 'soft' }) {
  return (
    <div className={`relative isolate overflow-hidden ${className}`}>
      {src ? (
        <img src={src} alt="" aria-hidden loading="lazy" decoding="async" className="nm-drift absolute inset-0 -z-20 h-full w-full object-cover" />
      ) : (
        <div aria-hidden className="absolute inset-0 -z-20 bg-[#140a0d]">
          <div className="absolute inset-0 opacity-50 [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:36px_36px] [mask-image:linear-gradient(180deg,#000,transparent_85%)]" />
          <div className="nm-float absolute -left-10 top-1/4 h-48 w-72 rounded-full bg-accent/40 blur-3xl" />
          <div className="absolute -right-16 -top-10 h-40 w-56 rounded-full bg-accent-deep/60 blur-3xl" />
        </div>
      )}
      <div
        aria-hidden
        className={`absolute inset-0 -z-10 ${shade === 'strong' ? 'bg-gradient-to-t from-[#09070A] via-[#09070A]/75 to-[#09070A]/10' : 'bg-gradient-to-t from-[#09070A]/90 via-[#09070A]/30 to-transparent'}`}
      />
      {children}
    </div>
  );
}
