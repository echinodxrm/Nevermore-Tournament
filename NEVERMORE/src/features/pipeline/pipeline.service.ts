import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { canInTournament } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { getResultsBoard } from '@/features/results/results.service';
import { computeQualifications, type GroupStanding, type QualificationMode } from '@/features/pipeline/stage-qualification.calculator';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/** Конвейер стадий (E): правило, расчёт допущенных, окно регистрации, журнал с откатом. */
export type QualStatus = 'admitted' | 'registered' | 'declined' | 'no_show' | 'replaced' | 'reserve';

export type PipelineView = {
  stage: { id: string; name: string };
  stages: Array<{ id: string; name: string }>;
  rule: { sourceStageId: string | null; mode: QualificationMode; count: number; reserveCount: number; requireProof: boolean; reserveWindowMinutes: number } | null;
  window: { opensAt: string; closesAt: string; notifiedAt: string | null; closedAt: string | null } | null;
  qualifications: Array<{
    id: string;
    teamId: string;
    teamName: string;
    teamTag: string;
    status: QualStatus;
    reserveOrder: number | null;
    origin: 'computed' | 'manual';
    sourcePlace: number | null;
    sourceGroup: string | null;
    respondBy: string | null;
    invitedAt: string | null;
    hasCaptainTg: boolean;
    groupName: string | null;
  }>;
  log: Array<{ id: number; action: string; teamName: string | null; details: Record<string, unknown>; createdAt: string; rolledBack: boolean; viaBot: boolean }>;
  groups: Array<{ id: string; name: string; startsAt: string | null; capacity: number; filled: number }>;
  canEdit: boolean;
};

export async function getPipeline(user: SessionUser, tournamentId: string, stageId: string): Promise<PipelineView> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const db = getDb();
  const stage = unwrapMaybe(await db.from('stages').select('id, name').eq('id', stageId).eq('tournament_id', tournamentId).maybeSingle(), 'pipeline.stage') as { id: string; name: string } | null;
  if (!stage) throw new AppError('not_found', 'Стадия не найдена');
  const [stagesRes, ruleRes, winRes, qRes, logRes, occRes] = await Promise.all([
    db.from('stages').select('id, name').eq('tournament_id', tournamentId).order('position'),
    db.from('stage_advancement_rules').select('*').eq('target_stage_id', stageId).maybeSingle(),
    db.from('stage_registration_windows').select('opens_at, closes_at, notified_at, closed_at').eq('stage_id', stageId).maybeSingle(),
    db
      .from('stage_qualifications')
      .select('id, team_id, status, reserve_order, origin, source_place, respond_by, invited_at, teams(name, tag, team_captains(telegram_user_id)), groups!stage_qualifications_source_group_id_fkey(name)')
      .eq('stage_id', stageId)
      .order('status')
      .order('reserve_order', { nullsFirst: true })
      .order('source_place', { nullsFirst: false }),
    db.from('advancement_log').select('id, action, details, created_at, rolled_back_at, actor_telegram_id, teams(name)').eq('stage_id', stageId).order('id', { ascending: false }).limit(60),
    db.rpc('stage_groups_occupancy', { p_stage_id: stageId }),
  ]);
  const rule = unwrapMaybe(ruleRes, 'pipeline.rule') as { source_stage_id: string | null; mode: QualificationMode; qualify_count: number; reserve_count: number; require_proof: boolean; reserve_window_minutes: number } | null;
  const win = unwrapMaybe(winRes, 'pipeline.window') as { opens_at: string; closes_at: string; notified_at: string | null; closed_at: string | null } | null;
  const quals = unwrap(qRes, 'pipeline.quals') as unknown as Array<{
    id: string;
    team_id: string;
    status: QualStatus;
    reserve_order: number | null;
    origin: 'computed' | 'manual';
    source_place: number | null;
    respond_by: string | null;
    invited_at: string | null;
    teams: { name: string; tag: string; team_captains: Array<{ telegram_user_id: number | null }> } | null;
    groups: { name: string } | null;
  }>;
  const slots = quals.length
    ? (unwrap(await db.from('group_slots').select('team_id, groups(name)').eq('stage_id', stageId).in('team_id', quals.map((q) => q.team_id)), 'pipeline.slots') as unknown as Array<{ team_id: string; groups: { name: string } | null }>)
    : [];
  const logRows = unwrap(logRes, 'pipeline.log') as unknown as Array<{ id: number; action: string; details: Record<string, unknown>; created_at: string; rolled_back_at: string | null; actor_telegram_id: number | null; teams: { name: string } | null }>;
  const occ = unwrap(occRes, 'pipeline.occupancy') as Array<{ group_id: string; name: string; starts_at: string | null; capacity: number; filled: number }>;
  return {
    stage,
    stages: (unwrap(stagesRes, 'pipeline.stages') as Array<{ id: string; name: string }>).filter((s) => s.id !== stageId),
    rule: rule
      ? { sourceStageId: rule.source_stage_id, mode: rule.mode, count: rule.qualify_count, reserveCount: rule.reserve_count, requireProof: rule.require_proof, reserveWindowMinutes: rule.reserve_window_minutes }
      : null,
    window: win ? { opensAt: win.opens_at, closesAt: win.closes_at, notifiedAt: win.notified_at, closedAt: win.closed_at } : null,
    qualifications: quals.map((q) => ({
      id: q.id,
      teamId: q.team_id,
      teamName: q.teams?.name ?? '—',
      teamTag: q.teams?.tag ?? '?',
      status: q.status,
      reserveOrder: q.reserve_order,
      origin: q.origin,
      sourcePlace: q.source_place,
      sourceGroup: q.groups?.name ?? null,
      respondBy: q.respond_by,
      invitedAt: q.invited_at,
      hasCaptainTg: (q.teams?.team_captains ?? []).some((c) => c.telegram_user_id !== null),
      groupName: slots.find((s) => s.team_id === q.team_id)?.groups?.name ?? null,
    })),
    log: logRows.map((l) => ({ id: l.id, action: l.action, teamName: l.teams?.name ?? null, details: l.details, createdAt: l.created_at, rolledBack: l.rolled_back_at !== null, viaBot: l.actor_telegram_id !== null })),
    groups: occ.map((g) => ({ id: g.group_id, name: g.name, startsAt: g.starts_at, capacity: g.capacity, filled: g.filled })),
    canEdit: canInTournament(toActor(user), 'stages.edit', access.context),
  };
}

async function requireStage(user: SessionUser, tournamentId: string, stageId: string) {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const s = unwrapMaybe(await getDb().from('stages').select('id, name').eq('id', stageId).eq('tournament_id', tournamentId).maybeSingle(), 'pipeline.stage_check') as { id: string; name: string } | null;
  if (!s) throw new AppError('not_found', 'Стадия не найдена');
  return s;
}

function audit(user: SessionUser, meta: RequestMeta, tournamentId: string, action: string, objectId: string, after: Record<string, unknown>) {
  return writeAudit({ actorUserId: user.id, actorRole: user.role, action, objectType: 'stage', objectId, tournamentId, after, ip: meta.ip, userAgent: meta.userAgent });
}

export type RuleInput = { sourceStageId: string | null; mode: QualificationMode; count: number; reserveCount: number; requireProof: boolean; reserveWindowMinutes: number };

export async function saveRule(user: SessionUser, tournamentId: string, stageId: string, input: RuleInput, meta: RequestMeta): Promise<void> {
  await requireStage(user, tournamentId, stageId);
  if (input.sourceStageId) {
    const ok = unwrapMaybe(await getDb().from('stages').select('id').eq('id', input.sourceStageId).eq('tournament_id', tournamentId).maybeSingle(), 'pipeline.source');
    if (!ok || input.sourceStageId === stageId) throw new AppError('validation', 'Стадия-источник из другого турнира или та же самая');
  }
  if (input.mode !== 'manual' && !input.sourceStageId) throw new AppError('validation', 'Выберите стадию, из которой проходят команды');
  unwrap(
    await getDb().from('stage_advancement_rules').upsert(
      {
        target_stage_id: stageId,
        tournament_id: tournamentId,
        source_stage_id: input.sourceStageId,
        mode: input.mode,
        qualify_count: input.count,
        reserve_count: input.reserveCount,
        require_proof: input.requireProof,
        reserve_window_minutes: input.reserveWindowMinutes,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'target_stage_id' },
    ),
    'pipeline.rule_save',
  );
  await audit(user, meta, tournamentId, 'pipeline.rule_saved', stageId, { ...input });
}

/** Расчёт допущенных по таблицам стадии-источника (все сохранённые игры, как в «Итогах»). */
export async function computeAndApply(user: SessionUser, tournamentId: string, stageId: string, meta: RequestMeta): Promise<number> {
  await requireStage(user, tournamentId, stageId);
  const rule = unwrapMaybe(await getDb().from('stage_advancement_rules').select('source_stage_id, mode, qualify_count, reserve_count').eq('target_stage_id', stageId).maybeSingle(), 'pipeline.rule_get') as {
    source_stage_id: string | null;
    mode: QualificationMode;
    qualify_count: number;
    reserve_count: number;
  } | null;
  if (!rule || rule.mode === 'manual' || !rule.source_stage_id) throw new AppError('validation', 'Сначала задайте правило: стадия-источник и «топ-N»');
  const groups = unwrap(await getDb().from('groups').select('id').eq('stage_id', rule.source_stage_id).order('position'), 'pipeline.source_groups') as Array<{ id: string }>;
  const standings: GroupStanding[] = [];
  for (const g of groups) {
    const board = await getResultsBoard(user, tournamentId, g.id);
    if (!board.games.some((x) => x.resultsRevision > 0)) continue;
    standings.push({
      groupId: g.id,
      rows: board.standings.rows.map((r) => ({ teamId: r.teamId, rank: r.rank, total: r.total, wwcd: r.wwcd, placementPoints: r.placementPoints, elimPoints: r.elimPoints })),
    });
  }
  if (standings.length === 0) throw new AppError('validation', 'В стадии-источнике ещё нет результатов');
  const rows = computeQualifications(standings, rule.mode, rule.qualify_count, rule.reserve_count).map((r) => ({ ...r, source_stage_id: rule.source_stage_id }));
  const res = unwrap(await getDb().rpc('apply_stage_qualifications', { p_stage_id: stageId, p_rows: rows, p_actor: user.id }), 'pipeline.apply') as { ok: boolean; inserted?: number; error?: string };
  if (!res.ok) throw new AppError('validation', 'Не удалось записать список');
  await audit(user, meta, tournamentId, 'pipeline.computed', stageId, { inserted: res.inserted ?? 0 });
  return res.inserted ?? 0;
}

export async function saveWindow(user: SessionUser, tournamentId: string, stageId: string, opensAt: string, closesAt: string, meta: RequestMeta): Promise<void> {
  await requireStage(user, tournamentId, stageId);
  if (new Date(closesAt) <= new Date(opensAt)) throw new AppError('validation', 'Дедлайн должен быть позже открытия');
  const existing = unwrapMaybe(await getDb().from('stage_registration_windows').select('closed_at').eq('stage_id', stageId).maybeSingle(), 'pipeline.window_get') as { closed_at: string | null } | null;
  // Продление после дедлайна: окно снова открыто, «не явившиеся» не возвращаются автоматически
  unwrap(
    await getDb().from('stage_registration_windows').upsert(
      {
        stage_id: stageId,
        tournament_id: tournamentId,
        opens_at: opensAt,
        closes_at: closesAt,
        closed_at: existing?.closed_at && new Date(closesAt) > new Date() ? null : (existing?.closed_at ?? null),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'stage_id' },
    ),
    'pipeline.window_save',
  );
  unwrap(await getDb().rpc('advancement_note', { p_tournament: tournamentId, p_stage: stageId, p_qual: null, p_team: null, p_action: 'window_set', p_details: { opens_at: opensAt, closes_at: closesAt }, p_user: user.id, p_tg: null }), 'pipeline.window_note');
  await audit(user, meta, tournamentId, 'pipeline.window_set', stageId, { opens_at: opensAt, closes_at: closesAt });
}

/** Повторно разослать приглашения тем, кто допущен, но не зарегистрировался. */
export async function resendInvites(user: SessionUser, tournamentId: string, stageId: string, meta: RequestMeta): Promise<number> {
  await requireStage(user, tournamentId, stageId);
  const rows = unwrap(
    await getDb().from('stage_qualifications').update({ invited_at: null }).eq('stage_id', stageId).eq('status', 'admitted').select('id'),
    'pipeline.resend',
  ) as Array<{ id: string }>;
  await audit(user, meta, tournamentId, 'pipeline.invites_resent', stageId, { count: rows.length });
  return rows.length;
}

export async function addQualification(user: SessionUser, tournamentId: string, stageId: string, teamId: string, asReserve: boolean, meta: RequestMeta): Promise<void> {
  await requireStage(user, tournamentId, stageId);
  const r = unwrap(await getDb().rpc('add_stage_qualification', { p_stage_id: stageId, p_team_id: teamId, p_as_reserve: asReserve, p_actor: user.id }), 'pipeline.add') as { ok: boolean; error?: string };
  if (!r.ok) throw new AppError(r.error === 'already_listed' ? 'conflict' : 'not_found', r.error === 'already_listed' ? 'Команда уже в списке' : 'Команда не найдена');
  await audit(user, meta, tournamentId, 'pipeline.added', stageId, { team: teamId, reserve: asReserve });
}

export async function removeQualification(user: SessionUser, tournamentId: string, stageId: string, qualificationId: string, meta: RequestMeta): Promise<void> {
  await requireStage(user, tournamentId, stageId);
  const own = unwrapMaybe(await getDb().from('stage_qualifications').select('id').eq('id', qualificationId).eq('stage_id', stageId).maybeSingle(), 'pipeline.own');
  if (!own) throw new AppError('not_found');
  const r = unwrap(await getDb().rpc('remove_stage_qualification', { p_qualification_id: qualificationId, p_actor: user.id }), 'pipeline.remove') as { ok: boolean; error?: string };
  if (!r.ok) throw new AppError('conflict', r.error === 'registered' ? 'Команда уже зарегистрирована — сначала снимите её (кнопка «Снять»)' : 'Не удалось убрать');
  await audit(user, meta, tournamentId, 'pipeline.removed', stageId, { qualification: qualificationId });
}

/** Снять зарегистрированную/допущенную команду от имени организатора (слот → резерву). */
export async function withdrawQualification(user: SessionUser, tournamentId: string, stageId: string, qualificationId: string, meta: RequestMeta): Promise<void> {
  await requireStage(user, tournamentId, stageId);
  const own = unwrapMaybe(await getDb().from('stage_qualifications').select('id').eq('id', qualificationId).eq('stage_id', stageId).maybeSingle(), 'pipeline.own');
  if (!own) throw new AppError('not_found');
  const r = unwrap(await getDb().rpc('decline_stage_slot', { p_qualification_id: qualificationId, p_telegram_user_id: null, p_actor: user.id }), 'pipeline.withdraw') as { ok: boolean; error?: string };
  if (!r.ok) throw new AppError('conflict', 'Команду сейчас нельзя снять');
  await audit(user, meta, tournamentId, 'pipeline.withdrawn', stageId, { qualification: qualificationId });
}

export async function rollbackEntry(user: SessionUser, tournamentId: string, stageId: string, logId: number, meta: RequestMeta): Promise<void> {
  await requireStage(user, tournamentId, stageId);
  const own = unwrapMaybe(await getDb().from('advancement_log').select('id').eq('id', logId).eq('stage_id', stageId).maybeSingle(), 'pipeline.log_own');
  if (!own) throw new AppError('not_found');
  const r = unwrap(await getDb().rpc('rollback_advancement', { p_log_id: logId, p_actor: user.id }), 'pipeline.rollback') as { ok: boolean; error?: string };
  const messages: Record<string, string> = {
    has_registered: 'Нельзя: из этого списка кто-то уже зарегистрировался',
    state_changed: 'Нельзя: состояние команды уже изменилось',
    already_rolled_back: 'Уже откачено',
    not_reversible: 'Это действие не откатывается',
    gone: 'Запись уже удалена',
  };
  if (!r.ok) throw new AppError('conflict', messages[r.error ?? ''] ?? 'Откат невозможен');
  await audit(user, meta, tournamentId, 'pipeline.rolled_back', stageId, { log: logId });
}

export async function tournamentTeamsForPicker(tournamentId: string): Promise<Array<{ id: string; name: string; tag: string }>> {
  const slots = unwrap(await getDb().from('group_slots').select('teams(id, name, tag), groups!inner(tournament_id)').eq('groups.tournament_id', tournamentId).not('team_id', 'is', null).limit(500), 'pipeline.teams') as unknown as Array<{ teams: { id: string; name: string; tag: string } | null }>;
  const map = new Map<string, { id: string; name: string; tag: string }>();
  for (const s of slots) if (s.teams) map.set(s.teams.id, s.teams);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}
