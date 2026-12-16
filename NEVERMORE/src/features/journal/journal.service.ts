import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import type { SessionUser } from '@/features/auth/auth.types';
import { buildJournal, type AdvancementRow, type JournalEvent, type SlotEventRow } from '@/features/journal/journal.helpers';

/** Журнал регистрации турнира (или одной стадии): слоты + решения по допуску. */
export async function getTournamentJournal(
  user: SessionUser,
  tournamentId: string,
  stageId: string | null,
): Promise<{ events: JournalEvent[]; stages: Array<{ id: string; name: string }> }> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const db = getDb();
  let slotQ = db
    .from('slot_events')
    .select('id, created_at, kind, source, team_name, team_tag, captain, slot_number, groups(name), stages(name)')
    .eq('tournament_id', tournamentId)
    .order('id', { ascending: false })
    .limit(300);
  let advQ = db
    .from('advancement_log')
    .select('id, created_at, action, details, rolled_back_at, teams(name, tag), stages(name)')
    .eq('tournament_id', tournamentId)
    .order('id', { ascending: false })
    .limit(150);
  if (stageId) {
    slotQ = slotQ.eq('stage_id', stageId);
    advQ = advQ.eq('stage_id', stageId);
  }
  const [slots, adv, stages] = await Promise.all([
    slotQ,
    advQ,
    db.from('stages').select('id, name, position').eq('tournament_id', tournamentId).order('position'),
  ]);
  const slotRows = (unwrap(slots, 'journal.slots') as unknown as Array<Omit<SlotEventRow, 'group' | 'stage'> & { groups: { name: string } | null; stages: { name: string } | null }>).map(
    (r) => ({ ...r, group: r.groups?.name ?? null, stage: r.stages?.name ?? null }),
  );
  const advRows = (
    unwrap(adv, 'journal.advancement') as unknown as Array<{
      id: number;
      created_at: string;
      action: string;
      details: Record<string, unknown> | null;
      rolled_back_at: string | null;
      teams: { name: string; tag: string } | null;
      stages: { name: string } | null;
    }>
  ).map(
    (r): AdvancementRow => ({
      id: r.id,
      created_at: r.created_at,
      action: r.action,
      details: r.details,
      team_name: r.teams?.name ?? null,
      team_tag: r.teams?.tag ?? null,
      stage: r.stages?.name ?? null,
      rolled_back: r.rolled_back_at !== null,
    }),
  );
  return {
    events: buildJournal(slotRows, advRows),
    stages: (unwrap(stages, 'journal.stages') as Array<{ id: string; name: string }>).map((s) => ({ id: s.id, name: s.name })),
  };
}
