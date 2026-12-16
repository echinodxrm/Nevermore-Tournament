/** Логотип Nevermore: растровые PNG/WebP нужных размеров (SVG-версии логотипа нет). */
export function NevermoreLogo({ size = 32, className = '' }: { size?: number; className?: string }) {
  const base = size <= 32 ? 64 : size <= 64 ? 128 : size <= 128 ? 256 : 512;
  return (
    <picture>
      <source srcSet={`/brand/nevermore-logo-${base}.webp`} type="image/webp" />
      <img
        src={`/brand/nevermore-logo-${base}.png`}
        alt="Nevermore"
        width={size}
        height={size}
        className={`rounded-xl ${className}`}
        decoding="async"
      />
    </picture>
  );
}
