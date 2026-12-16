import { ZoneMark } from '@/components/brand/ZoneMark';

export function StateLoading({ rows = 3, hero = false }: { rows?: number; hero?: boolean }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Загрузка">
      {hero && (
        <div className="nm-skeleton flex h-52 w-full items-center justify-center rounded-3xl">
          <ZoneMark size={72} animated className="opacity-60" />
        </div>
      )}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="nm-skeleton h-20 w-full rounded-card" style={{ opacity: 1 - i * 0.18 }} />
      ))}
    </div>
  );
}
