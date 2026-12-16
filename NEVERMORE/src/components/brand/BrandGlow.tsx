/** Декоративный логотип в красной подсветке — для шапок без баннера и пустых обложек. */
export function BrandGlow({ size = 240, className = '', rotate = -6 }: { size?: number; className?: string; rotate?: number }) {
  const src = size <= 128 ? 256 : 512;
  return (
    <div aria-hidden className={`pointer-events-none ${className}`} style={{ width: size, height: size }}>
      <div className="absolute inset-0 scale-125 rounded-full bg-accent/25 blur-[60px]" />
      <picture>
        <source srcSet={`/brand/nevermore-logo-${src}.webp`} type="image/webp" />
        <img src={`/brand/nevermore-logo-${src}.png`} alt="" width={size} height={size} className="relative h-full w-full rounded-[22%]" style={{ transform: `rotate(${rotate}deg)` }} />
      </picture>
    </div>
  );
}
