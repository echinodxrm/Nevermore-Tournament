/**
 * Мотив «зоны» PUBG: внешний круг сужается к безопасной области. Чистый SVG без JS.
 * animated — один проход сужения при появлении (уважает prefers-reduced-motion через CSS).
 */
export function ZoneMark({ size = 48, animated = false, className = '' }: { size?: number; animated?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden className={className}>
      <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(91,155,255,0.35)" strokeWidth="1.5" strokeDasharray="3 5" className={animated ? 'origin-center animate-spin-slow' : ''} />
      <circle cx="56" cy="46" r="28" fill="rgba(91,155,255,0.06)" stroke="rgba(255,255,255,0.75)" strokeWidth="1.5" className={animated ? 'origin-[56px_46px] animate-zone-shrink' : ''} />
      <circle cx="60" cy="42" r="3.2" fill="#E50F18" />
    </svg>
  );
}
