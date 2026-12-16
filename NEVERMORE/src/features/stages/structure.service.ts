import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { addDays, bulkPlan, intervalMinutes } from '@/features/stages/schedule-templates';
import { resolveScheduleChoice, scheduleTemplatesForTournament } from '@/features/stages/schedule-templates.service';
import { structureFlow, structureGroupName } from '@/features/stages/structure-presets';
import { syncGroupMatches } from '@/features/stages/stages.service';
import type { StructurePlan } from '@/features/stages/structure.schemas';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

type SyncGroup = Parameters<typeof syncGroupMatches>[0];

/**
 * «Мастер структуры»: стадии, группы с расписанием, игры и правила проходки одним действием.
 * Если что-то падает посередине, созданные стадии удаляются (вместе с группами и играми) —
 * турнир остаётся как был.
 */
export async function createStructure(user: SessionUser, plan: StructurePlan, meta: RequestMeta): Promise<{ stages: number; groups: number }> {
  const access = await requireTournamentAccess(user, plan.tournamentId, 'stages.edit');
  const templates = await scheduleTemplatesForTournament(user, access.ownerId);
  const resolved = plan.stages.map((s) => resolveScheduleChoice(s.schedule, templates));
  const flow = structureFlow(plan.stages);
  const schedules = plan.stages.map((s, i) => bulkPlan(s.groups, addDays(plan.firstDate, flow[i]!.dayOffset), resolved[i]!, s.perSlot));
  if (schedules.some((p) => p === null)) throw new AppError('validation', 'Неверная дата первого дня', { firstDate: 'Неверная дата' });

  const db = getDb();
  const last = unwrapMaybe(
    await db.from('stages').select('position').eq('tournament_id', plan.tournamentId).order('position', { ascending: false }).limit(1).maybeSingle(),
    'structure.last_stage',
  ) as { position: number } | null;
  let position = (last?.position ?? -1) + 1;
  const createdStageIds: string[] = [];
  let groupsCreated = 0;

  try {
    let previousStageId: string | null = null;
    for (let i = 0; i < plan.stages.length; i += 1) {
      const row = plan.stages[i]!;
      const tpl = resolved[i]![0]!;
      const stage = unwrap(
        await db
          .from('stages')
          .insert({
            tournament_id: plan.tournamentId,
            name: row.name,
            status: 'registration',
            is_final: i === plan.stages.length - 1,
            games_count: tpl.gamesCount,
            game_interval_minutes: intervalMinutes(tpl),
            game_minutes: tpl.gameMinutes,
            position,
          })
          .select('id, games_count, game_interval_minutes, map_preset')
          .single(),
        'structure.stage',
      ) as { id: string; games_count: number; game_interval_minutes: number; map_preset: string | null };
      createdStageIds.push(stage.id);
      position += 1;

      const starts = schedules[i]!;
      const groups = unwrap(
        await db
          .from('groups')
          .insert(
            starts.map((s, g) => ({
              stage_id: stage.id,
              tournament_id: plan.tournamentId,
              name: structureGroupName(row.name, row.groups, g),
              capacity: row.capacity,
              starts_at: s.startsAt,
              position: g,
            })),
          )
          .select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline'),
        'structure.groups',
      ) as SyncGroup[];
      for (const g of groups) await syncGroupMatches(g, stage);
      groupsCreated += groups.length;

      const prev = i > 0 ? plan.stages[i - 1]! : null;
      if (previousStageId && prev?.advancePerGroup) {
        unwrap(
          await db.from('stage_advancement_rules').upsert(
            {
              target_stage_id: stage.id,
              tournament_id: plan.tournamentId,
              source_stage_id: previousStageId,
              mode: 'top_per_group',
              qualify_count: prev.advancePerGroup,
              reserve_count: plan.reserveCount,
              require_proof: plan.requireProof,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'target_stage_id' },
          ),
          'structure.rule',
        );
      }
      previousStageId = stage.id;
    }
  } catch (error) {
    if (createdStageIds.length > 0) {
      const { error: cleanupError } = await db.from('stages').delete().in('id', createdStageIds).eq('tournament_id', plan.tournamentId);
      if (cleanupError) logger.error('structure.cleanup_failed', { tournamentId: plan.tournamentId, stages: createdStageIds.length });
    }
    throw error;
  }

  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'stage.structure_created',
    objectType: 'tournament',
    objectId: plan.tournamentId,
    tournamentId: plan.tournamentId,
    after: {
      first_date: plan.firstDate,
      stages: plan.stages.map((s) => ({ name: s.name, groups: s.groups, capacity: s.capacity, advance: s.advancePerGroup, schedule: s.schedule })),
    },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { stages: createdStageIds.length, groups: groupsCreated };
}
