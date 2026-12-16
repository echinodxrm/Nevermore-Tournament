import { UiBadge } from '@/components/ui/UiBadge';
import { formatDateTime } from '@/lib/helpers.format';
import { jobKindLabel, jobStatus } from '@/features/telegram/telegram-status.helpers';
import type { TournamentJob } from '@/features/telegram/telegram-bindings.service';

/** Последние задачи бота: организатор видит, что ушло в чат, а что застряло и почему. */
export function JobStatusList({ jobs }: { jobs: TournamentJob[] }) {
  if (jobs.length === 0) return <p className="text-sm text-muted">Бот пока ничего не отправлял по этому турниру.</p>;
  return (
    <ul className="divide-y divide-line/60">
      {jobs.map((j) => {
        const s = jobStatus(j.status);
        return (
          <li key={j.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
            <span className="font-medium">{jobKindLabel(j.kind)}</span>
            <UiBadge tone={s.tone}>{s.label}</UiBadge>
            {j.attempts > 1 && <span className="text-xs text-muted">попыток: {j.attempts}</span>}
            <span className="ml-auto text-xs tabular-nums text-muted">{formatDateTime(j.sentAt ?? j.createdAt)}</span>
            {j.lastError && j.status !== 'sent' && <p className="w-full text-xs text-warn">{j.lastError}</p>}
          </li>
        );
      })}
    </ul>
  );
}
