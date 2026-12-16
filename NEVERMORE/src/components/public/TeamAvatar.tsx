/** Логотип команды; без логотипа — тег на тёмно-красном фоне, оттенок постоянный для команды. */
function hueShift(tag: string): number {
  let h = 0;
  for (const ch of tag) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (h % 40) - 20;
}

export function TeamAvatar({ tag, logoUrl, size = 44 }: { tag: string; logoUrl: string | null; size?: number }) {
  const radius = size >= 64 ? 'rounded-2xl' : 'rounded-xl';
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        className={`shrink-0 bg-raised object-cover ring-1 ring-inset ring-white/10 ${radius}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      aria-hidden
      style={{ width: size, height: size, filter: `hue-rotate(${hueShift(tag)}deg)`, fontSize: Math.max(10, Math.round(size * 0.32)) }}
      className={`flex shrink-0 items-center justify-center bg-gradient-to-br from-accent-deep to-[#1a0a0d] font-display font-extrabold uppercase tracking-wide text-hi ring-1 ring-inset ring-white/10 ${radius}`}
    >
      {tag.slice(0, 3)}
    </div>
  );
}
