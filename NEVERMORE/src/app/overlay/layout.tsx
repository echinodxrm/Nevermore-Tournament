/** Оверлеи для OBS: прозрачный фон, без сезонных украшений сайта. */
export default function OverlayLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <style>{'.nm-decor{display:none!important}'}</style>
      {children}
    </>
  );
}
