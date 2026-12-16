import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';

/** Раздел, который подключается на следующем этапе работ: честное пустое состояние без кнопок-заглушек. */
export function StageNotice({ title, stage, points }: { title: string; stage: number; points: string[] }) {
  return (
    <UiCard className="space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <UiBadge tone="warn">Этап {stage}</UiBadge>
        <h2 className="text-lg font-bold">{title}</h2>
      </div>
      <p className="text-sm text-muted">Раздел подключается на этапе {stage}. Что здесь появится:</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-white/85">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </UiCard>
  );
}
