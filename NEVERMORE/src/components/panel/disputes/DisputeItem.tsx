import Link from 'next/link';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { resolveDisputeAction } from '@/features/disputes/disputes.actions';
import { waitingLabel } from '@/features/disputes/disputes.helpers';
import { formatDateTime } from '@/lib/helpers.format';
import type { PanelDispute } from '@/features/disputes/disputes.service';

const STATUS: Record<PanelDispute['status'], { label: string; tone: 'warn' | 'ok' | 'danger' | 'muted' }> = {
  open: { label: 'На рассмотрении', tone: 'warn' },
  accepted: { label: 'Принята', tone: 'ok' },
  rejected: { label: 'Отклонена', tone: 'danger' },
  withdrawn: { label: 'Отозвана', tone: 'muted' },
};

/** Жалоба в очереди судей: что оспаривают, скриншот, решение (видит капитан). */
export function DisputeItem({ tournamentId, dispute: d, canReview, compact = false }: { tournamentId: string; dispute: PanelDispute; canReview: boolean; compact?: boolean }) {
  const wait = d.status === 'open' ? waitingLabel(d.createdAt) : null;
  const shot = `/api/panel/disputes/${d.id}/screenshot?tournamentId=${tournamentId}`;
  return (
    <li className={`space-y-3 p-4 ${d.status === 'open' ? 'bg-warn/[0.04]' : ''}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <UiBadge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</UiBadge>
        {wait && <span className={`text-xs font-semibold ${wait.overdue ? 'text-danger' : 'text-muted'}`}>{wait.text}</span>}
        <span className="font-semibold">
          [{d.teamTag}] {d.teamName}
        </span>
        {!compact && (
          <Link href={`/panel/tournaments/${tournamentId}/groups/${d.groupId}/results`} className="text-hi hover:underline">
            {d.stageName} · {d.groupName}, игра {d.gameNumber}
          </Link>
        )}
        {compact && <span className="text-muted">игра {d.gameNumber}</span>}
        <span className="ml-auto text-xs text-muted">{formatDateTime(d.createdAt)}</span>
      </div>
      <p className="whitespace-pre-line text-sm text-white/85">{d.reason}</p>
      {d.hasScreenshot && (
        <a href={shot} target="_blank" rel="noopener noreferrer" className="inline-block overflow-hidden rounded-xl border border-line">
          <img src={shot} alt="Скриншот к жалобе" loading="lazy" className="max-h-56 w-auto" />
        </a>
      )}
      {d.status !== 'open' && d.resolution && (
        <p className="rounded-xl bg-white/[0.04] px-3 py-2 text-sm">
          <span className="text-muted">Решение{d.resolvedBy ? ` (@${d.resolvedBy})` : ''}: </span>
          {d.resolution}
        </p>
      )}
      {d.status === 'open' && canReview && (
        <UiActionForm action={resolveDisputeAction} submitLabel="Сохранить решение" pendingText="Сохраняем…" fieldLabels={{ resolution: 'Решение' }} className="space-y-3">
          <input type="hidden" name="tournamentId" value={tournamentId} />
          <input type="hidden" name="disputeId" value={d.id} />
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="decision" value="accepted" required className="h-4 w-4 accent-accent" /> Принять
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="decision" value="rejected" className="h-4 w-4 accent-accent" /> Отклонить
            </label>
          </div>
          <textarea
            name="resolution"
            required
            minLength={3}
            maxLength={1000}
            rows={2}
            aria-label="Решение для капитана"
            placeholder="Например: место исправлено на 3, таблица обновлена / на скриншоте 2 место, результат верный"
            className="w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 text-sm outline-none focus:border-accent"
          />
        </UiActionForm>
      )}
    </li>
  );
}
