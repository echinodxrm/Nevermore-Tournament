import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { processUploadedImage } from '@/lib/image-processing.server';
import { uploadPublicImage } from '@/lib/storage-upload.server';
import { writeAudit } from '@/features/audit/audit.service';
import { createTournament } from '@/features/tournaments/tournaments.service';
import { syncGroupMatches } from '@/features/stages/stages.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';
import { DEFAULT_GAME_INTERVAL, externalKeyFor, mapPreset, type TransferPlan } from '@/features/transfer/transfer.helpers';

export type TransferResult = { id: string; duplicate: boolean; stages: number; groups: number };

/**
 * Создать турнир по плану переноса: черновик (на сайте не виден, пока организатор не опубликует),
 * стадии с картами, группы с временем, игры и правила проходки. Повтор того же плана —
 * возвращает уже созданный турнир (свой) или отказ (чужой), второй турнир не появится.
 */
export async function importTournament(user: SessionUser, plan: TransferPlan, banner: File | null, meta: RequestMeta): Promise<TransferResult> {
  const db = getDb();
  const key = plan.externalKey ?? externalKeyFor(plan);
  const existing = unwrapMaybe(await db.from('tournaments').select('id, owner_id').eq('external_key', key).maybeSingle(), 'transfer.dupe') as { id: string; owner_id: string } | null;
  if (existing) {
    if (existing.owner_id !== user.id && user.role !== 'owner') throw new AppError('conflict', 'Этот турнир уже перенесён другим организатором');
    return { id: existing.id, duplicate: true, stages: 0, groups: 0 };
  }

  const starts = plan.stages.flatMap((s) => s.groups.map((g) => g.startsAt)).filter((v): v is string => !!v).sort();
  const tournamentId = await createTournament(
    user,
    {
      title: plan.title,
      description: plan.description,
      startsAt: starts[0] ?? null,
      endsAt: starts[starts.length - 1] ?? null,
      prizeText: plan.prizeText,
      formatText: plan.stages.map((s) => s.name).join(' → ').slice(0, 200) || null,
    },
    meta,
  );

  try {
    const { error: keyError } = await db
      .from('tournaments')
      .update({ external_key: key, organizer_url: plan.organizerUrl, captain_chat_url: plan.captainChatUrl })
      .eq('id', tournamentId);
    // Гонка: тот же план перенесли параллельно — уникальный индекс не даст второй турнир
    if (keyError) throw keyError.code === '23505' ? new AppError('conflict', 'Этот турнир уже перенесён') : new AppError('internal', 'Не удалось сохранить турнир');

    let groupsCreated = 0;
    let previousStageId: string | null = null;
    let previousAdvance: number | null = null;
    for (let i = 0; i < plan.stages.length; i += 1) {
      const s = plan.stages[i]!;
      const stage = unwrap(
        await db
          .from('stages')
          .insert({
            tournament_id: tournamentId,
            name: s.name,
            status: 'registration',
            is_final: i === plan.stages.length - 1,
            games_count: s.gamesCount,
            game_interval_minutes: DEFAULT_GAME_INTERVAL,
            map_preset: mapPreset(s.maps),
            position: i,
          })
          .select('id, games_count, game_interval_minutes, map_preset')
          .single(),
        'transfer.stage',
      ) as { id: string; games_count: number; game_interval_minutes: number; map_preset: string | null };

      if (s.groups.length) {
        const groups = unwrap(
          await db
            .from('groups')
            .insert(s.groups.map((g, gi) => ({ stage_id: stage.id, tournament_id: tournamentId, name: g.name, capacity: plan.capacity, starts_at: g.startsAt, position: gi })))
            .select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline'),
          'transfer.groups',
        ) as Parameters<typeof syncGroupMatches>[0][];
        for (const g of groups) await syncGroupMatches(g, stage);
        groupsCreated += groups.length;
      }

      if (previousStageId && previousAdvance) {
        unwrap(
          await db.from('stage_advancement_rules').upsert(
            {
              target_stage_id: stage.id,
              tournament_id: tournamentId,
              source_stage_id: previousStageId,
              mode: 'top_per_group',
              qualify_count: previousAdvance,
              reserve_count: 0,
              require_proof: plan.requireProof,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'target_stage_id' },
          ),
          'transfer.rule',
        );
      }
      previousStageId = stage.id;
      previousAdvance = s.advancePerGroup;
    }

    if (banner) {
      const path = await uploadPublicImage('tournaments', await processUploadedImage(banner, 'tournament_banner'));
      unwrap(await db.from('tournaments').update({ banner_path: path }).eq('id', tournamentId), 'transfer.banner');
    }

    await writeAudit({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'tournament.transferred',
      objectType: 'tournament',
      objectId: tournamentId,
      tournamentId,
      after: { key, stages: plan.stages.length, groups: groupsCreated, organizer: plan.organizerUrl },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { id: tournamentId, duplicate: false, stages: plan.stages.length, groups: groupsCreated };
  } catch (error) {
    // Не оставляем полупустой турнир: удаляем целиком (стадии, группы и игры уйдут каскадом)
    const { error: cleanup } = await db.from('tournaments').delete().eq('id', tournamentId);
    if (cleanup) logger.error('transfer.cleanup_failed', { tournamentId });
    throw error;
  }
}
