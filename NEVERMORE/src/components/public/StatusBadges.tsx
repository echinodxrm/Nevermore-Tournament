import { UiBadge } from '@/components/ui/UiBadge';
import { getDict } from '@/lib/i18n/i18n.server';
import type { GroupStatus, MatchStatus, StageStatus, TournamentStatus } from '@/features/public/public-dto.mappers';

export function TournamentStatusBadge({ status }: { status: TournamentStatus }) {
  const tone = status === 'live' ? 'accent' : status === 'finished' ? 'muted' : 'hi';
  return (
    <UiBadge tone={tone} dot={status === 'live'}>
      {getDict().status.tournament[status]}
    </UiBadge>
  );
}

/** hideScheduled — в ленте расписания «Запланирован» не нужен: это и так видно по времени. */
export function MatchStatusBadge({ status, hideScheduled = false }: { status: MatchStatus; hideScheduled?: boolean }) {
  if (hideScheduled && status === 'scheduled') return null;
  const tone = status === 'live' ? 'accent' : status === 'finished' ? 'muted' : status === 'postponed' ? 'warn' : 'muted';
  return (
    <UiBadge tone={tone} dot={status === 'live'}>
      {getDict().status.match[status]}
    </UiBadge>
  );
}

export function StageStatusBadge({ status }: { status: StageStatus }) {
  const tone = status === 'running' ? 'accent' : status === 'finished' ? 'ok' : status === 'confirmation' ? 'warn' : 'muted';
  return (
    <UiBadge tone={tone} dot={status === 'running'}>
      {getDict().status.stage[status]}
    </UiBadge>
  );
}

export function GroupStatusBadge({ status }: { status: GroupStatus }) {
  const tone = status === 'running' ? 'accent' : status === 'finished' ? 'ok' : status === 'confirming' ? 'warn' : 'muted';
  return (
    <UiBadge tone={tone} dot={status === 'running'}>
      {getDict().status.group[status]}
    </UiBadge>
  );
}
