import 'server-only';
import { randomUUID } from 'node:crypto';
import { aiImageAvailable, renderAiResultsImage } from '@/features/results/results-ai-image.server';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { getServerEnv } from '@/config/env.config';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { uploadPrivateFile } from '@/lib/storage-upload.server';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { enqueueBotJob, ownerSubscriptionActive, PRIORITY } from '@/features/telegram/telegram-outbox.service';
import { renderResultsImage } from '@/features/templates/results-image.service';
import { listTemplatesForTournament, type TemplateSummary } from '@/features/templates/templates.service';
import { loadPublishedGroupStandings } from '@/features/results/published-standings.service';
import { buildAutopostText, CAPTION_LIMIT, findGameWinner, TEXT_LIMIT, type AutopostInput } from '@/features/results/results-autopost.text';
import { listTournamentRecords, newRecordsForMatch, recomputeStageRecords } from '@/features/records/stage-records.service';
import { formatRecordValue } from '@/features/records/stage-records.calculator';
import { postResultsToDiscord } from '@/features/discord/discord.service';
import { hasOpenDispute } from '@/features/disputes/disputes.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Автопост итогов (5Б, 5Г): после публикации игры бот отправляет в тему «Результаты»
 * WWCD, новые рекорды стадии и таблицу группы. Есть шаблон картинки и нет неопубликованных
 * игр — PNG с подписью, иначе — текст по опубликованным ревизиям.
 */

type Binding = { id: string; chat_id: number; thread_id: number | null; group_id: string | null };

export type AutopostSettings = {
  enabled: boolean;
  templateId: string | null;
  /** Картинку рисует Claude Haiku (если на площадке задан ключ) */
  aiImage: boolean;
  aiAvailable: boolean;
  templates: TemplateSummary[];
  /** Рекорд «серия в топ-N»: N */
  streakTop: number;
  /** Темы «Результаты»: где-то должна быть, иначе включать нечего */
  resultsBindings: number;
};

export async function getAutopostSettings(user: SessionUser, tournamentId: string): Promise<AutopostSettings> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const [t, templates, bindings] = await Promise.all([
    getDb().from('tournaments').select('autopost_enabled, results_template_id, record_streak_top, results_ai_image').eq('id', tournamentId).single(),
    listTemplatesForTournament(user, access.ownerId),
    getDb().from('tg_chat_bindings').select('id').eq('tournament_id', tournamentId).eq('purpose', 'results').eq('is_active', true).limit(50),
  ]);
  const row = unwrap(t, 'autopost.settings') as { autopost_enabled: boolean; results_template_id: string | null; record_streak_top: number; results_ai_image: boolean };
  return {
    enabled: row.autopost_enabled,
    streakTop: row.record_streak_top,
    templateId: templates.some((x) => x.id === row.results_template_id) ? row.results_template_id : null,
    aiImage: row.results_ai_image,
    aiAvailable: aiImageAvailable(),
    templates,
    resultsBindings: (unwrap(bindings, 'autopost.bindings') as unknown[]).length,
  };
}

export async function saveAutopostSettings(
  user: SessionUser,
  tournamentId: string,
  input: { enabled: boolean; templateId: string | null; streakTop: number; aiImage?: boolean },
  meta: RequestMeta,
): Promise<void> {
  const access = await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  if (input.templateId) {
    const templates = await listTemplatesForTournament(user, access.ownerId);
    if (!templates.some((x) => x.id === input.templateId)) throw new AppError('validation', 'Шаблон не найден');
  }
  unwrap(
    await getDb()
      .from('tournaments')
      .update({ autopost_enabled: input.enabled, results_template_id: input.templateId, record_streak_top: input.streakTop, results_ai_image: input.aiImage ?? false })
      .eq('id', tournamentId),
    'autopost.save',
  );
  // N серии изменился — рекорды стадий пересчитываются сразу
  const stages = unwrap(await getDb().from('stages').select('id').eq('tournament_id', tournamentId).limit(50), 'autopost.stages') as Array<{ id: string }>;
  for (const s of stages) await recomputeStageRecords(tournamentId, s.id);
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.autopost_settings',
    objectType: 'tournament',
    objectId: tournamentId,
    tournamentId,
    after: { enabled: input.enabled, template: input.templateId, streakTop: input.streakTop },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

/** Тема для группы: своя привязка группы важнее общей привязки турнира. */
function pickBinding(bindings: Binding[], groupId: string): Binding | null {
  return bindings.find((b) => b.group_id === groupId) ?? bindings.find((b) => b.group_id === null) ?? null;
}

function tournamentUrl(slug: string, isPublic: boolean): string | null {
  const base = getServerEnv().APP_BASE_URL;
  if (!isPublic || !base.startsWith('https://')) return null;
  return `${base}/events/${slug}`;
}

/**
 * После публикации или снятия игры: пересчёт рекордов стадии и автопост (WWCD, новый рекорд,
 * таблица, рекорды стадий). Первая публикация игры постится всегда; повторная — только если
 * сменился победитель или рекорд, с пометкой «обновлено». Никогда не бросает: публикация уже
 * прошла, сбой автопоста — запись в лог.
 */
export async function afterPublishChange(
  user: SessionUser,
  tournamentId: string,
  groupId: string,
  matchId: string,
  published: boolean,
): Promise<'sent_photo' | 'sent_text' | 'skipped'> {
  try {
    const match = unwrapMaybe(
      await getDb().from('matches').select('game_number, stage_id, finalized_revision').eq('id', matchId).eq('group_id', groupId).maybeSingle(),
      'autopost.match',
    ) as { game_number: number; stage_id: string; finalized_revision: number | null } | null;
    if (!match) return 'skipped';
    await recomputeStageRecords(tournamentId, match.stage_id);
    if (!published || match.finalized_revision === null) return 'skipped';
    // Пока по игре открыта жалоба, автопост ждёт решения судьи (ТЗ C)
    if (await hasOpenDispute(matchId)) return 'skipped';

    const t = unwrapMaybe(
      await getDb().from('tournaments').select('autopost_enabled, results_template_id, results_ai_image').eq('id', tournamentId).maybeSingle(),
      'autopost.tournament',
    ) as { autopost_enabled: boolean; results_template_id: string | null; results_ai_image: boolean } | null;
    if (!t?.autopost_enabled) return 'skipped';

    const bindings = unwrap(
      await getDb()
        .from('tg_chat_bindings')
        .select('id, chat_id, thread_id, group_id')
        .eq('tournament_id', tournamentId)
        .eq('purpose', 'results')
        .eq('is_active', true)
        .limit(50),
      'autopost.bindings',
    ) as Binding[];
    const binding = pickBinding(bindings, groupId);
    if (!binding) return 'skipped';
    if (!(await ownerSubscriptionActive(tournamentId))) return 'skipped';

    const data = await loadPublishedGroupStandings(tournamentId, groupId);
    if (!data || data.standings.rows.length === 0) return 'skipped';

    const winnerId = findGameWinner(data.standings.rows, match.game_number);
    const winnerRow = winnerId ? data.standings.rows.find((r) => r.teamId === winnerId) : undefined;
    const winnerCell = winnerRow?.perGame[match.game_number];
    const { records: newRecords, streakTop } = await newRecordsForMatch(tournamentId, match.stage_id, matchId);
    const recordKeys = newRecords.map((r) => `${r.metric}:${r.value}:${r.teamId}`).sort();

    const previous = unwrapMaybe(await getDb().from('match_autoposts').select('revision, winner_team_id, record_keys').eq('match_id', matchId).maybeSingle(), 'autopost.previous') as {
      revision: number;
      winner_team_id: string | null;
      record_keys: string[];
    } | null;
    if (previous) {
      if (previous.revision === match.finalized_revision) return 'skipped';
      const sameRecords = [...previous.record_keys].sort().join('|') === recordKeys.join('|');
      if (previous.winner_team_id === winnerId && sameRecords) {
        // Исправление без смены победителя и рекордов: в тему не постим, запоминаем ревизию
        await getDb().from('match_autoposts').update({ revision: match.finalized_revision }).eq('match_id', matchId);
        return 'skipped';
      }
    }

    const all = await listTournamentRecords(tournamentId);
    const byStage = new Map<string, string[]>();
    for (const r of all.records) byStage.set(r.stageName, [...(byStage.get(r.stageName) ?? []), formatRecordValue(r, all.streakTop)]);
    const teamLabel = (id: string) => {
      const team = data.teams.get(id);
      return team ? `[${team.tag}] ${team.name}` : '—';
    };

    const input: AutopostInput = {
      tournamentTitle: data.tournament.title,
      stageName: data.stage.name,
      groupName: data.group.name,
      gameNumber: match.game_number,
      gamesPublished: data.gamesPublished,
      gamesTotal: data.stage.gamesCount,
      winner:
        winnerId && winnerCell
          ? { name: data.teams.get(winnerId)?.name ?? '—', tag: data.teams.get(winnerId)?.tag ?? '?', points: winnerCell.points, kills: winnerCell.kills }
          : null,
      newRecords: newRecords.map((r) => `Новый рекорд стадии ${data.stage.name}: ${formatRecordValue(r, streakTop)} — ${teamLabel(r.teamId)}`),
      stageRecords: [...byStage.entries()].map(([stage, values]) => `${stage} — ${values.join(', ')}`),
      updated: previous !== null,
      rows: data.standings.rows
        .filter((r) => r.games > 0)
        .map((r) => ({ rank: r.rank, name: data.teams.get(r.teamId)?.name ?? '—', tag: data.teams.get(r.teamId)?.tag ?? '?', total: r.total, kills: r.kills, wwcd: r.wwcd })),
      url: tournamentUrl(data.tournament.slug, data.tournament.isPublic),
    };
    const target = { chat_id: Number(binding.chat_id), ...(binding.thread_id ? { thread_id: Number(binding.thread_id) } : {}) };
    const common = {
      priority: PRIORITY.background,
      chatId: binding.chat_id,
      tournamentId,
      createdBy: user.id,
      // Одна публикация на ревизию игры (ТЗ C: dedupe по игре и ревизии)
      dedupeKey: `autopost:${matchId}:${match.finalized_revision}`,
      expiresAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
    };

    let outcome: 'sent_photo' | 'sent_text' = 'sent_text';
    let sentPhoto = false;
    if (t.results_ai_image && aiImageAvailable()) {
      // Haiku рисует 10–40 секунд: судья не ждёт, картинка (или текст при сбое) уйдёт фоном
      const aiData = {
        tournament: input.tournamentTitle,
        stage: input.stageName,
        group: input.groupName,
        gameNumber: input.gameNumber,
        gamesPublished: input.gamesPublished,
        gamesTotal: input.gamesTotal,
        updated: input.updated,
        winner: input.winner,
        records: input.newRecords.slice(0, 3),
        rows: input.rows.map((r) => ({ rank: r.rank, name: r.name, tag: r.tag, wwcd: r.wwcd, kills: r.kills, total: r.total })),
      };
      void (async () => {
        try {
          const png = await renderAiResultsImage(aiData);
          if (png) {
            const path = `renders/${randomUUID()}.png`;
            await uploadPrivateFile(PRIVATE_BUCKET, path, png, 'image/png');
            await enqueueBotJob({ kind: 'send_photo', payload: { ...target, storage_path: path, caption: buildAutopostText(input, { maxRows: 3, limit: CAPTION_LIMIT }) }, ...common });
          } else {
            await enqueueBotJob({ kind: 'send_text', payload: { ...target, text: buildAutopostText(input, { maxRows: 25, limit: TEXT_LIMIT }) }, ...common });
          }
        } catch (e) {
          logger.error('autopost.ai_background_failed', { tournamentId, groupId, error: e instanceof Error ? e.message : 'unknown' });
        }
      })();
      sentPhoto = true;
      outcome = 'sent_photo';
    } else if (t.results_template_id) {
      try {
        const image = await renderResultsImage(user, tournamentId, groupId, t.results_template_id);
        // Картинка строится по всем сохранённым играм: если есть неопубликованные — шлём текст
        if (image.unpublishedGames === 0) {
          const path = `renders/${randomUUID()}.png`;
          await uploadPrivateFile(PRIVATE_BUCKET, path, image.png, 'image/png');
          await enqueueBotJob({ kind: 'send_photo', payload: { ...target, storage_path: path, caption: buildAutopostText(input, { maxRows: 3, limit: CAPTION_LIMIT }) }, ...common });
          sentPhoto = true;
          outcome = 'sent_photo';
        }
      } catch (e) {
        logger.warn('autopost.image_failed', { tournamentId, groupId, error: e instanceof Error ? e.message : 'unknown' });
      }
    }
    if (!sentPhoto) await enqueueBotJob({ kind: 'send_text', payload: { ...target, text: buildAutopostText(input, { maxRows: 25, limit: TEXT_LIMIT }) }, ...common });
    unwrap(
      await getDb()
        .from('match_autoposts')
        .upsert({ match_id: matchId, revision: match.finalized_revision, winner_team_id: winnerId, record_keys: recordKeys, posted_at: new Date().toISOString() }, { onConflict: 'match_id' }),
      'autopost.remember',
    );
    await postResultsToDiscord(tournamentId, input);
    return outcome;
  } catch (e) {
    logger.error('autopost.failed', { tournamentId, groupId, matchId, error: e instanceof Error ? e.message : 'unknown' });
    return 'skipped';
  }
}
