import 'server-only';
import { AppError } from '@/lib/app-error.errors';
import type { RequestMeta } from '@/lib/request-context.server';
import { tmaPanelUser, type TmaPrincipal } from '@/features/tma/tma-auth.service';
import type { SessionUser } from '@/features/auth/auth.types';
import { listPanelTournaments } from '@/features/tournaments/tournaments.service';
import { listTournamentStages } from '@/features/stages/stages.service';
import { getGroupBoard, releaseSlot, setSlotConfirmed, setSlotVip } from '@/features/slots/slots.service';
import { getTournamentJournal } from '@/features/journal/journal.service';
import { decideRoster, getProofBoard } from '@/features/proofs/proofs.service';
import { createTournament } from '@/features/tournaments/tournaments.service';
import { createStructure } from '@/features/stages/structure.service';
import { STRUCTURE_PRESETS } from '@/features/stages/structure-presets';
import { getDb } from '@/lib/database.client';
import { logger } from '@/lib/app-logger.logger';
import { parseAnnouncement } from '@/features/transfer/transfer-ai.server';
import { importTournament } from '@/features/transfer/transfer.service';
import type { TransferPlan } from '@/features/transfer/transfer.helpers';
import { toOrgGroup, toOrgProofs, toOrgStage, toOrgTournament, type OrgQuickCreate, type OrgSlotAction } from '@/features/tma/tma-org.helpers';

/**
 * Режим организатора в Mini App. Это та же панель: права, подписка и аудит —
 * в сервисах панели; здесь только вход по токену Mini App и компактные ответы.
 */
export function requireTmaOrganizer(principal: TmaPrincipal): SessionUser {
  const user = tmaPanelUser(principal);
  if (!user) throw new AppError('forbidden', 'Привяжите Telegram к аккаунту панели: Панель → Профиль → Telegram');
  return user;
}

export async function orgTournaments(user: SessionUser) {
  return (await listPanelTournaments(user)).map(toOrgTournament);
}

export async function orgStages(user: SessionUser, tournamentId: string) {
  const { stages } = await listTournamentStages(user, tournamentId);
  return stages.map(toOrgStage);
}

export async function orgGroup(user: SessionUser, tournamentId: string, groupId: string) {
  return toOrgGroup(await getGroupBoard(user, tournamentId, groupId));
}

export async function orgSlotAction(user: SessionUser, input: { tournamentId: string; groupId: string; slotId: string; action: OrgSlotAction }, meta: RequestMeta) {
  const { tournamentId, groupId, slotId, action } = input;
  if (action === 'confirm' || action === 'unconfirm') await setSlotConfirmed(user, tournamentId, groupId, slotId, action === 'confirm', meta);
  else if (action === 'vip' || action === 'unvip') await setSlotVip(user, tournamentId, groupId, slotId, action === 'vip', meta);
  else await releaseSlot(user, tournamentId, groupId, slotId, meta);
  return orgGroup(user, tournamentId, groupId);
}

export async function orgJournal(user: SessionUser, tournamentId: string, stageId: string | null) {
  const j = await getTournamentJournal(user, tournamentId, stageId);
  return { events: j.events.slice(0, 120), stages: j.stages };
}

export async function orgProofs(user: SessionUser, tournamentId: string) {
  return toOrgProofs(await getProofBoard(user, tournamentId));
}

export async function orgProofDecision(user: SessionUser, input: { tournamentId: string; rosterId: string; decision: 'accept' | 'release' }, meta: RequestMeta) {
  await decideRoster(user, input.tournamentId, input.rosterId, input.decision, meta);
  return orgProofs(user, input.tournamentId);
}

/** Быстрое создание: турнир-черновик + стадии и группы по готовому формату (тот же «Мастер структуры»). */
export async function orgQuickCreate(user: SessionUser, input: OrgQuickCreate, meta: RequestMeta): Promise<{ id: string; stages: number; groups: number }> {
  const preset = STRUCTURE_PRESETS.find((p) => p.id === input.presetId);
  if (!preset) throw new AppError('validation', 'Выберите формат турнира');
  const id = await createTournament(
    user,
    { title: input.title, description: '', startsAt: null, endsAt: null, prizeText: input.prizeText, formatText: preset.name },
    meta,
  );
  try {
    if (input.organizerUrl) await getDb().from('tournaments').update({ organizer_url: input.organizerUrl }).eq('id', id);
    const r = await createStructure(user, { tournamentId: id, firstDate: input.firstDate, reserveCount: 0, requireProof: input.requireProof, stages: preset.rows.map((row) => ({ ...row })) }, meta);
    return { id, ...r };
  } catch (error) {
    // Формат не создался — не оставляем пустой турнир
    const { error: cleanup } = await getDb().from('tournaments').delete().eq('id', id);
    if (cleanup) logger.error('tma.quick_create_cleanup_failed', { id });
    throw error;
  }
}

export async function orgParseAnnouncement(text: string): Promise<TransferPlan> {
  return parseAnnouncement(text);
}

export async function orgTransfer(user: SessionUser, plan: TransferPlan, meta: RequestMeta) {
  return importTournament(user, plan, null, meta);
}

export function orgPresets() {
  return STRUCTURE_PRESETS.map((p) => ({ id: p.id, name: p.name, hint: p.hint }));
}
