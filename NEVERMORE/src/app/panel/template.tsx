/**
 * template.tsx пересоздаётся при каждом переходе (в отличие от layout): новая страница мягко
 * проявляется. Только прозрачность — без сдвигов, чтобы не мешать чтению и прокрутке.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade-in">{children}</div>;
}
