import 'server-only';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess, type TournamentAccess } from '@/features/roles/tournament-access.service';
import { loadTournamentPoints } from '@/features/points/points.service';
import { buildPointsSnapshot } from '@/features/results/points.config';
import {
  mapForGame,
  type GroupStatus,
  type MatchStatus,
  type PanelGroupSummary,
  type PanelMatch,
  type PanelStage,
  type StageStatus,
} from '@/features/stages/stages.types';
import { bulkPlan, intervalMinutes, mskStartIso, type ScheduleTemplate } from '@/features/stages/schedule-templates';
import { resolveScheduleChoice, scheduleTemplatesForTournament } from '@/features/stages/schedule-templates.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

type GroupRow = {
  id: string;
  name: string;
  position: number;
  capacity: number;
  status: GroupStatus;
  starts_at: string | null;
  map_name: string | null;
  group_slots: Array<{ team_id: string | null; confirmed_at: string | null }> | null;
};

type StageRow = {
  id: string;
  name: string;
  position: number;
  status: StageStatus;
  is_final: boolean;
  stream_url: string | null;
  stream_enabled: boolean;
  cover_path: string | null;
  map_preset: string | null;
  games_count: number;
  game_interval_minutes: number;
  game_minutes: number | null;
  points_snapshot_at: string | null;
  groups: GroupRow[] | null;
};

const STAGE_COLUMNS =
  'id, name, position, status, is_final, map_preset, games_count, game_interval_minutes, game_minutes, points_snapshot_at, stream_url, stream_enabled, cover_path, groups(id, name, position, capacity, status, starts_at, map_name, group_slots(team_id, confirmed_at))';

export function toGroupSummary(g: GroupRow): PanelGroupSummary {
  const taken = (g.group_slots ?? []).filter((s) => s.team_id !== null);
  return {
    id: g.id,
    name: g.name,
    position: g.position,
    capacity: g.capacity,
    status: g.status,
    startsAt: g.starts_at,
    mapName: g.map_name,
    filled: taken.length,
    confirmed: taken.filter((s) => s.confirmed_at !== null).length,
    overCapacity: taken.length > g.capacity,
  };
}

function toStage(r: StageRow): PanelStage {
  const groups = [...(r.groups ?? [])].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)).map(toGroupSummary);
  return {
    id: r.id,
    name: r.name,
    position: r.position,
    status: r.status,
    isFinal: r.is_final,
    coverUrl: publicStorageUrl(r.cover_path),
    coverPath: r.cover_path,
    streamUrl: r.stream_url,
    streamEnabled: r.stream_enabled,
    mapPreset: r.map_preset,
    gamesCount: r.games_count,
    gameIntervalMinutes: r.game_interval_minutes,
    gameMinutes: r.game_minutes,
    pointsSnapshotAt: r.points_snapshot_at,
    groups,
    totals: {
      groups: groups.length,
      filled: groups.reduce((n, g) => n + g.filled, 0),
      capacity: groups.reduce((n, g) => n + g.capacity, 0),
    },
  };
}

export async function listTournamentStages(user: SessionUser, tournamentId: string): Promise<{ stages: PanelStage[]; access: TournamentAccess }> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const rows = unwrap(
    await getDb().from('stages').select(STAGE_COLUMNS).eq('tournament_id', tournamentId).order('position').order('created_at'),
    'stages.list',
  ) as unknown as StageRow[];
  return { stages: rows.map(toStage), access };
}

type StageCore = {
  id: string;
  tournament_id: string;
  name: string;
  status: StageStatus;
  games_count: number;
  game_interval_minutes: number;
  game_minutes: number | null;
  map_preset: string | null;
  position: number;
  points_snapshot: unknown;
};

/** Стадия строго внутри турнира из запроса (IDOR: id стадии чужого турнира → «не найдено»). */
async function loadStage(tournamentId: string, stageId: string): Promise<StageCore> {
  const row = unwrapMaybe(
    await getDb()
      .from('stages')
      .select('id, tournament_id, name, status, games_count, game_interval_minutes, game_minutes, map_preset, position, points_snapshot')
      .eq('id', stageId)
      .eq('tournament_id', tournamentId)
      .maybeSingle(),
    'stages.load',
  ) as StageCore | null;
  if (!row) throw new AppError('not_found', 'Стадия не найдена');
  return row;
}

type GroupCore = { id: string; stage_id: string; tournament_id: string; name: string; capacity: number; status: GroupStatus; starts_at: string | null; map_name: string | null; confirm_deadline: string | null };

export async function loadGroupInTournament(tournamentId: string, groupId: string): Promise<GroupCore> {
  const row = unwrapMaybe(
    await getDb()
      .from('groups')
      .select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline')
      .eq('id', groupId)
      .eq('tournament_id', tournamentId)
      .maybeSingle(),
    'groups.load',
  ) as GroupCore | null;
  if (!row) throw new AppError('not_found', 'Группа не найдена');
  return row;
}

function audit(user: SessionUser, meta: RequestMeta, action: string, objectType: string, objectId: string, tournamentId: string, before?: Record<string, unknown> | null, after?: Record<string, unknown> | null) {
  return writeAudit({ actorUserId: user.id, actorRole: user.role, action, objectType, objectId, tournamentId, before, after, ip: meta.ip, userAgent: meta.userAgent });
}

// ---------------------------------------------------------------------
// Снимок очков стадии (5C): при старте стадии настройки турнира копируются в стадию
// ---------------------------------------------------------------------

async function takeStageSnapshot(tournamentId: string, stageId: string, onlyIfMissing: boolean): Promise<boolean> {
  const points = await loadTournamentPoints(tournamentId);
  const snapshot = buildPointsSnapshot(points.config, points.sourceLabel.slice(0, 60));
  let query = getDb()
    .from('stages')
    .update({ points_snapshot: snapshot, points_snapshot_at: snapshot.takenAt })
    .eq('id', stageId)
    .eq('tournament_id', tournamentId);
  if (onlyIfMissing) query = query.is('points_snapshot', null);
  const updated = unwrap(await query.select('id'), 'stages.snapshot') as Array<{ id: string }>;
  return updated.length > 0;
}

export async function refreshStageSnapshot(user: SessionUser, tournamentId: string, stageId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const stage = await loadStage(tournamentId, stageId);
  await takeStageSnapshot(tournamentId, stageId, false);
  await audit(user, meta, 'stage.points_snapshot_refreshed', 'stage', stageId, tournamentId, { had_snapshot: stage.points_snapshot !== null }, null);
}

// ---------------------------------------------------------------------
// Стадии
// ---------------------------------------------------------------------

export type StageFields = {
  name: string;
  status: StageStatus;
  isFinal: boolean;
  mapPreset: string | null;
  gamesCount: number;
  gameIntervalMinutes: number;
  gameMinutes: number | null;
  scheduleChoice?: string | null;
};

/** Шаблон времени в форме стадии подменяет число игр, интервал и длительность. */
async function withSchedule(user: SessionUser, ownerId: string, fields: StageFields): Promise<StageFields> {
  if (!fields.scheduleChoice) {
    if (fields.gameMinutes !== null && fields.gameMinutes > fields.gameIntervalMinutes) {
      throw new AppError('validation', 'Игра не может длиться дольше интервала между играми', { gameMinutes: 'Не больше интервала' });
    }
    return fields;
  }
  const [tpl] = resolveScheduleChoice(fields.scheduleChoice, await scheduleTemplatesForTournament(user, ownerId));
  return { ...fields, gamesCount: tpl!.gamesCount, gameIntervalMinutes: intervalMinutes(tpl!), gameMinutes: tpl!.gameMinutes };
}

export async function createStage(user: SessionUser, tournamentId: string, rawFields: StageFields, meta: RequestMeta): Promise<string> {
  const access = await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const { scheduleChoice: _choice, ...fields } = await withSchedule(user, access.ownerId, rawFields);
  const last = unwrapMaybe(
    await getDb().from('stages').select('position').eq('tournament_id', tournamentId).order('position', { ascending: false }).limit(1).maybeSingle(),
    'stages.last',
  ) as { position: number } | null;
  const created = unwrap(
    await getDb()
      .from('stages')
      .insert({
        tournament_id: tournamentId,
        name: fields.name,
        status: fields.status,
        is_final: fields.isFinal,
        map_preset: fields.mapPreset,
        games_count: fields.gamesCount,
        game_interval_minutes: fields.gameIntervalMinutes,
        game_minutes: fields.gameMinutes,
        position: (last?.position ?? -1) + 1,
      })
      .select('id')
      .single(),
    'stages.create',
  ) as { id: string };
  if (fields.status === 'running') await takeStageSnapshot(tournamentId, created.id, true);
  await audit(user, meta, 'stage.created', 'stage', created.id, tournamentId, null, { ...fields });
  return created.id;
}

export async function updateStage(user: SessionUser, tournamentId: string, stageId: string, rawFields: StageFields, meta: RequestMeta): Promise<void> {
  const access = await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const { scheduleChoice: _choice, ...fields } = await withSchedule(user, access.ownerId, rawFields);
  const before = await loadStage(tournamentId, stageId);
  unwrap(
    await getDb()
      .from('stages')
      .update({
        name: fields.name,
        status: fields.status,
        is_final: fields.isFinal,
        map_preset: fields.mapPreset,
        games_count: fields.gamesCount,
        game_interval_minutes: fields.gameIntervalMinutes,
        game_minutes: fields.gameMinutes,
      })
      .eq('id', stageId)
      .eq('tournament_id', tournamentId),
    'stages.update',
  );
  if (fields.status === 'running' && before.status !== 'running') await takeStageSnapshot(tournamentId, stageId, true);
  if (
    before.games_count !== fields.gamesCount ||
    before.game_interval_minutes !== fields.gameIntervalMinutes ||
    before.map_preset !== fields.mapPreset
  ) {
    const groups = unwrap(
      await getDb().from('groups').select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline').eq('stage_id', stageId),
      'stages.groups_for_sync',
    ) as GroupCore[];
    const stageAfter = { ...before, games_count: fields.gamesCount, game_interval_minutes: fields.gameIntervalMinutes, map_preset: fields.mapPreset };
    for (const g of groups) await syncGroupMatches(g, stageAfter, { recomputeTimes: before.game_interval_minutes !== fields.gameIntervalMinutes });
  }
  await audit(
    user,
    meta,
    'stage.updated',
    'stage',
    stageId,
    tournamentId,
    { name: before.name, status: before.status, games_count: before.games_count },
    { name: fields.name, status: fields.status, games_count: fields.gamesCount },
  );
}

export async function deleteStage(user: SessionUser, tournamentId: string, stageId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const before = await loadStage(tournamentId, stageId);
  // Аудит до удаления: каскад уберёт группы, слоты, игры и их результаты
  await audit(user, meta, 'stage.deleted', 'stage', stageId, tournamentId, { name: before.name, status: before.status }, null);
  unwrap(await getDb().from('stages').delete().eq('id', stageId).eq('tournament_id', tournamentId), 'stages.delete');
}

/** Поменять стадию местами с соседней (порядок на сайте и в панели). */
export async function moveStage(user: SessionUser, tournamentId: string, stageId: string, direction: 'up' | 'down'): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const rows = unwrap(
    await getDb().from('stages').select('id, position').eq('tournament_id', tournamentId).order('position').order('created_at'),
    'stages.order',
  ) as Array<{ id: string; position: number }>;
  const index = rows.findIndex((r) => r.id === stageId);
  if (index < 0) throw new AppError('not_found', 'Стадия не найдена');
  const swapWith = direction === 'up' ? index - 1 : index + 1;
  if (swapWith < 0 || swapWith >= rows.length) return;
  const ordered = [...rows];
  const tmp = ordered[index] as { id: string; position: number };
  ordered[index] = ordered[swapWith] as { id: string; position: number };
  ordered[swapWith] = tmp;
  // Позиции переписываются целиком (0..n-1): так нет дублей даже после старых данных
  for (const [position, row] of ordered.entries()) {
    if (rows[position]?.id !== row.id || row.position !== position) {
      unwrap(await getDb().from('stages').update({ position }).eq('id', row.id).eq('tournament_id', tournamentId), 'stages.reorder');
    }
  }
}

// ---------------------------------------------------------------------
// Игры группы (matches): games_count игр, время = старт группы + интервал
// ---------------------------------------------------------------------

type MatchCore = { id: string; game_number: number; starts_at: string | null; status: MatchStatus; results_revision: number; map_name: string | null };

function gameStart(groupStartsAt: string | null, intervalMinutes: number, gameNumber: number): string | null {
  if (!groupStartsAt) return null;
  return new Date(new Date(groupStartsAt).getTime() + (gameNumber - 1) * intervalMinutes * 60_000).toISOString();
}

/**
 * Приводит игры группы к настройкам стадии: создаёт недостающие, удаляет лишние без результатов
 * (игры с результатами не удаляются никогда), пересчитывает время несыгранных.
 */
export async function syncGroupMatches(
  group: GroupCore,
  stage: Pick<StageCore, 'games_count' | 'game_interval_minutes' | 'map_preset'>,
  options: { recomputeTimes?: boolean; postponed?: boolean } = {},
): Promise<void> {
  const db = getDb();
  const existing = unwrap(
    await db.from('matches').select('id, game_number, starts_at, status, results_revision, map_name').eq('group_id', group.id),
    'matches.sync_load',
  ) as MatchCore[];
  const byNumber = new Map(existing.map((m) => [m.game_number, m]));

  const missing: Array<Record<string, unknown>> = [];
  for (let n = 1; n <= stage.games_count; n += 1) {
    if (!byNumber.has(n)) {
      missing.push({
        tournament_id: group.tournament_id,
        stage_id: group.stage_id,
        group_id: group.id,
        game_number: n,
        starts_at: gameStart(group.starts_at, stage.game_interval_minutes, n),
        map_name: mapForGame(stage.map_preset, group.map_name, n),
      });
    }
  }
  if (missing.length > 0) {
    unwrap(await db.from('matches').upsert(missing, { onConflict: 'group_id,game_number', ignoreDuplicates: true }), 'matches.sync_insert');
  }

  const extra = existing.filter((m) => m.game_number > stage.games_count && m.results_revision === 0).map((m) => m.id);
  if (extra.length > 0) unwrap(await db.from('matches').delete().in('id', extra).eq('results_revision', 0), 'matches.sync_delete');

  if (options.recomputeTimes) {
    for (const m of existing) {
      if (m.game_number > stage.games_count || m.results_revision > 0 || m.status === 'finished' || m.status === 'live') continue;
      const startsAt = gameStart(group.starts_at, stage.game_interval_minutes, m.game_number);
      const status: MatchStatus = options.postponed && m.starts_at !== null ? 'postponed' : m.status;
      if (startsAt !== m.starts_at || status !== m.status) {
        unwrap(await db.from('matches').update({ starts_at: startsAt, status }).eq('id', m.id).eq('results_revision', 0), 'matches.sync_time');
      }
    }
  }
}

export async function listGroupMatches(groupId: string): Promise<PanelMatch[]> {
  const rows = unwrap(
    await getDb()
      .from('matches')
      .select('id, game_number, starts_at, status, map_name, results_revision, finalized_revision, finalized_at, finalize_count')
      .eq('group_id', groupId)
      .order('game_number'),
    'matches.list',
  ) as Array<{
    id: string;
    game_number: number;
    starts_at: string | null;
    status: MatchStatus;
    map_name: string | null;
    results_revision: number;
    finalized_revision: number | null;
    finalized_at: string | null;
    finalize_count: number;
  }>;
  return rows.map((m) => ({
    id: m.id,
    gameNumber: m.game_number,
    startsAt: m.starts_at,
    status: m.status,
    mapName: m.map_name,
    resultsRevision: m.results_revision,
    finalizedRevision: m.finalized_revision,
    finalizedAt: m.finalized_at,
    finalizeCount: m.finalize_count,
  }));
}

// ---------------------------------------------------------------------
// Группы
// ---------------------------------------------------------------------

export type GroupFields = { name: string; capacity: number; startsAt: string | null; mapName: string | null; confirmDeadline: string | null };

async function nextGroupPosition(stageId: string): Promise<number> {
  const last = unwrapMaybe(
    await getDb().from('groups').select('position').eq('stage_id', stageId).order('position', { ascending: false }).limit(1).maybeSingle(),
    'groups.last',
  ) as { position: number } | null;
  return (last?.position ?? -1) + 1;
}

/**
 * Шаблон времени задаёт стадии число игр, длительность и интервал. Если стадия настроена иначе,
 * она приводится к шаблону (игры с результатами не трогаются) — организатор видит это в сообщении.
 */
async function alignStageToTemplate(stage: StageCore, tpl: ScheduleTemplate): Promise<{ stage: StageCore; note: string | null }> {
  const interval = intervalMinutes(tpl);
  if (stage.games_count === tpl.gamesCount && stage.game_interval_minutes === interval && stage.game_minutes === tpl.gameMinutes) {
    return { stage, note: null };
  }
  unwrap(
    await getDb()
      .from('stages')
      .update({ games_count: tpl.gamesCount, game_interval_minutes: interval, game_minutes: tpl.gameMinutes })
      .eq('id', stage.id)
      .eq('tournament_id', stage.tournament_id),
    'stages.align_schedule',
  );
  const after: StageCore = { ...stage, games_count: tpl.gamesCount, game_interval_minutes: interval, game_minutes: tpl.gameMinutes };
  const groups = unwrap(
    await getDb().from('groups').select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline').eq('stage_id', stage.id),
    'stages.groups_for_align',
  ) as GroupCore[];
  for (const g of groups) await syncGroupMatches(g, after, { recomputeTimes: stage.game_interval_minutes !== interval });
  return { stage: after, note: `Стадия переведена на ${tpl.gamesCount} игр по ${tpl.gameMinutes} мин с перерывом ${tpl.breakMinutes}` };
}

export async function createGroup(
  user: SessionUser,
  tournamentId: string,
  stageId: string,
  fields: GroupFields,
  meta: RequestMeta,
  schedule: { choice: string; date: string | null } | null = null,
): Promise<{ id: string; stageNote: string | null }> {
  const access = await requireTournamentAccess(user, tournamentId, 'stages.edit');
  let stage = await loadStage(tournamentId, stageId);
  let startsAt = fields.startsAt;
  let stageNote: string | null = null;
  if (schedule) {
    const [tpl] = resolveScheduleChoice(schedule.choice, await scheduleTemplatesForTournament(user, access.ownerId));
    if (!schedule.date) throw new AppError('validation', 'Укажите дату группы', { startDate: 'Нужна дата для шаблона' });
    startsAt = mskStartIso(schedule.date, tpl!.startTime);
    if (!startsAt) throw new AppError('validation', 'Неверная дата', { startDate: 'Неверная дата' });
    ({ stage, note: stageNote } = await alignStageToTemplate(stage, tpl!));
  }
  const created = unwrap(
    await getDb()
      .from('groups')
      .insert({
        stage_id: stageId,
        tournament_id: tournamentId,
        name: fields.name,
        capacity: fields.capacity,
        starts_at: startsAt,
        map_name: fields.mapName,
        confirm_deadline: fields.confirmDeadline,
        position: await nextGroupPosition(stageId),
      })
      .select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline')
      .single(),
    'groups.create',
  ) as GroupCore;
  await syncGroupMatches(created, stage);
  await audit(user, meta, 'group.created', 'group', created.id, tournamentId, null, { stage: stage.name, ...fields, startsAt, schedule: schedule?.choice ?? null });
  return { id: created.id, stageNote };
}

/** «A, B, … Z, AA, AB…» для пакетного создания. */
export function letterName(index: number): string {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

export async function createGroupsBulk(
  user: SessionUser,
  tournamentId: string,
  stageId: string,
  input: {
    count: number;
    naming: 'letters' | 'numbers';
    prefix: string;
    capacity: number;
    firstStartsAt: string | null;
    gapMinutes: number;
    scheduleChoice?: string | null;
    firstDate?: string | null;
    perSlot?: number;
  },
  meta: RequestMeta,
): Promise<{ created: number; stageNote: string | null }> {
  const access = await requireTournamentAccess(user, tournamentId, 'stages.edit');
  let stage = await loadStage(tournamentId, stageId);
  let plan: string[] | null = null;
  let stageNote: string | null = null;
  if (input.scheduleChoice) {
    const templates = resolveScheduleChoice(input.scheduleChoice, await scheduleTemplatesForTournament(user, access.ownerId));
    if (!input.firstDate) throw new AppError('validation', 'Укажите дату первой группы', { firstDate: 'Нужна дата для шаблона' });
    const planned = bulkPlan(input.count, input.firstDate, templates, input.perSlot ?? 1);
    if (!planned) throw new AppError('validation', 'Неверная дата', { firstDate: 'Неверная дата' });
    plan = planned.map((p) => p.startsAt);
    ({ stage, note: stageNote } = await alignStageToTemplate(stage, templates[0]!));
  }
  const existingNames = new Set(
    (unwrap(await getDb().from('groups').select('name').eq('stage_id', stageId), 'groups.names') as Array<{ name: string }>).map((g) => g.name.toLowerCase()),
  );
  const start = await nextGroupPosition(stageId);
  const rows: Array<Record<string, unknown>> = [];
  let suffixIndex = 0;
  for (let i = 0; i < input.count; i += 1) {
    let name = '';
    // Пропускаем уже занятые имена: повторное нажатие не создаёт «A» второй раз
    do {
      const suffix = input.naming === 'letters' ? letterName(suffixIndex) : String(suffixIndex + 1);
      name = `${input.prefix}${input.prefix && input.naming === 'letters' && !input.prefix.endsWith(' ') ? ' ' : ''}${suffix}`.trim().slice(0, 40);
      suffixIndex += 1;
    } while (existingNames.has(name.toLowerCase()) && suffixIndex < 1000);
    existingNames.add(name.toLowerCase());
    rows.push({
      stage_id: stageId,
      tournament_id: tournamentId,
      name,
      capacity: input.capacity,
      starts_at: plan ? plan[i] : input.firstStartsAt ? new Date(new Date(input.firstStartsAt).getTime() + i * input.gapMinutes * 60_000).toISOString() : null,
      position: start + i,
    });
  }
  const created = unwrap(
    await getDb().from('groups').insert(rows).select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline'),
    'groups.bulk_create',
  ) as GroupCore[];
  for (const g of created) await syncGroupMatches(g, stage);
  await audit(user, meta, 'group.bulk_created', 'stage', stageId, tournamentId, null, {
    count: created.length,
    names: created.map((g) => g.name),
    schedule: input.scheduleChoice ?? null,
  });
  return { created: created.length, stageNote };
}

/** Обложка стадии: шапка из библиотеки (своя или владельца турнира) или снять. */
export async function setStageCover(user: SessionUser, tournamentId: string, stageId: string, assetId: string | null, meta: RequestMeta): Promise<void> {
  const access = await requireTournamentAccess(user, tournamentId, 'stages.edit');
  let path: string | null = null;
  if (assetId) {
    const asset = unwrapMaybe(await getDb().from('media_assets').select('path, uploaded_by').eq('id', assetId).eq('kind', 'tournament_header').maybeSingle(), 'stages.cover_asset') as {
      path: string;
      uploaded_by: string | null;
    } | null;
    const allowed = asset && (user.role === 'owner' || asset.uploaded_by === user.id || asset.uploaded_by === access.ownerId);
    if (!asset || !allowed) throw new AppError('not_found', 'Шапка не найдена');
    path = asset.path;
  }
  const rows = unwrap(await getDb().from('stages').update({ cover_path: path }).eq('id', stageId).eq('tournament_id', tournamentId).select('id'), 'stages.cover') as unknown[];
  if (!rows.length) throw new AppError('not_found');
  await audit(user, meta, 'stage.cover', 'stage', stageId, tournamentId, null, { cover: Boolean(path) });
}

/** Трансляция стадии: ссылка YouTube/Twitch и показ на странице турнира. */
export async function setStageStream(user: SessionUser, tournamentId: string, stageId: string, input: { url: string | null; enabled: boolean }, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  if (input.url && !/^https:\/\/\S{8,290}$/.test(input.url)) throw new AppError('validation', 'Ссылка должна начинаться с https://');
  if (input.enabled && !input.url) throw new AppError('validation', 'Укажите ссылку на трансляцию');
  const rows = unwrap(
    await getDb().from('stages').update({ stream_url: input.url, stream_enabled: input.enabled }).eq('id', stageId).eq('tournament_id', tournamentId).select('id'),
    'stages.stream',
  ) as unknown[];
  if (!rows.length) throw new AppError('not_found');
  await audit(user, meta, 'stage.stream', 'stage', stageId, tournamentId, null, { enabled: input.enabled, has_url: Boolean(input.url) });
}

/** С какого слота авторегистрация из чата вписывает команды (меньшие номера — только вручную). */
export async function setGroupAutoSlotFrom(user: SessionUser, tournamentId: string, groupId: string, from: number, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  const group = await loadGroupInTournament(tournamentId, groupId);
  if (!Number.isInteger(from) || from < 1 || from > group.capacity) throw new AppError('validation', `Номер слота — от 1 до ${group.capacity} (вместимость группы)`);
  unwrap(await getDb().from('groups').update({ auto_slot_from: from }).eq('id', groupId).eq('tournament_id', tournamentId), 'groups.auto_slot');
  await audit(user, meta, 'group.auto_slot_from', 'group', groupId, tournamentId, null, { auto_slot_from: from });
}

export async function updateGroup(
  user: SessionUser,
  tournamentId: string,
  groupId: string,
  fields: GroupFields & { status: GroupStatus },
  meta: RequestMeta,
): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const before = await loadGroupInTournament(tournamentId, groupId);
  const after = unwrap(
    await getDb()
      .from('groups')
      .update({
        name: fields.name,
        capacity: fields.capacity,
        starts_at: fields.startsAt,
        map_name: fields.mapName,
        confirm_deadline: fields.confirmDeadline,
        status: fields.status,
      })
      .eq('id', groupId)
      .eq('tournament_id', tournamentId)
      .select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline')
      .single(),
    'groups.update',
  ) as GroupCore;
  const timeChanged = before.starts_at !== fields.startsAt;
  if (timeChanged || before.map_name !== fields.mapName) {
    const stage = await loadStage(tournamentId, before.stage_id);
    // Перенос уже назначенного времени помечает несыгранные игры «перенесён»
    await syncGroupMatches(after, stage, { recomputeTimes: timeChanged, postponed: timeChanged && before.starts_at !== null });
  }
  await audit(
    user,
    meta,
    'group.updated',
    'group',
    groupId,
    tournamentId,
    { name: before.name, capacity: before.capacity, starts_at: before.starts_at, status: before.status },
    { name: fields.name, capacity: fields.capacity, starts_at: fields.startsAt, status: fields.status },
  );
}

export async function setGroupStatus(user: SessionUser, tournamentId: string, groupId: string, status: GroupStatus, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const before = await loadGroupInTournament(tournamentId, groupId);
  unwrap(await getDb().from('groups').update({ status }).eq('id', groupId).eq('tournament_id', tournamentId), 'groups.status');
  await audit(user, meta, 'group.status_changed', 'group', groupId, tournamentId, { status: before.status }, { status });
}

export async function deleteGroup(user: SessionUser, tournamentId: string, groupId: string, meta: RequestMeta): Promise<string> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const before = await loadGroupInTournament(tournamentId, groupId);
  await audit(user, meta, 'group.deleted', 'group', groupId, tournamentId, { name: before.name, stage_id: before.stage_id }, null);
  unwrap(await getDb().from('groups').delete().eq('id', groupId).eq('tournament_id', tournamentId), 'groups.delete');
  return before.stage_id;
}

export type MatchFields = { startsAt: string | null; mapName: string | null; status: MatchStatus };

export async function updateMatch(user: SessionUser, tournamentId: string, groupId: string, matchId: string, fields: MatchFields, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const before = unwrapMaybe(
    await getDb().from('matches').select('id, starts_at, status, map_name').eq('id', matchId).eq('group_id', groupId).maybeSingle(),
    'matches.load',
  ) as { id: string; starts_at: string | null; status: MatchStatus; map_name: string | null } | null;
  if (!before) throw new AppError('not_found', 'Игра не найдена');
  // Сдвиг уже назначенного времени без явной смены статуса = «перенесён»
  const status: MatchStatus =
    fields.status === before.status && before.starts_at !== null && fields.startsAt !== before.starts_at && before.status === 'scheduled' ? 'postponed' : fields.status;
  unwrap(
    await getDb().from('matches').update({ starts_at: fields.startsAt, map_name: fields.mapName, status }).eq('id', matchId).eq('group_id', groupId),
    'matches.update',
  );
  await audit(
    user,
    meta,
    'match.updated',
    'match',
    matchId,
    tournamentId,
    { starts_at: before.starts_at, status: before.status, map_name: before.map_name },
    { starts_at: fields.startsAt, status, map_name: fields.mapName },
  );
}

// ---------------------------------------------------------------------
// Массовые действия (B, P1): сдвиг времени нескольких групп стадии разом
// ---------------------------------------------------------------------

/**
 * Сдвигает старт выбранных групп стадии на minutes (±). Идущие и завершённые группы не трогаются;
 * несыгранные игры пересчитываются и помечаются «перенесён». Дедлайн подтверждений сдвигается вместе со стартом.
 */
export async function shiftStageGroups(
  user: SessionUser,
  tournamentId: string,
  stageId: string,
  input: { minutes: number; groupIds: string[] },
  meta: RequestMeta,
): Promise<{ shifted: number; skipped: number }> {
  await requireTournamentAccess(user, tournamentId, 'stages.edit');
  const stage = await loadStage(tournamentId, stageId);
  const groups = unwrap(
    await getDb().from('groups').select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline').eq('stage_id', stageId).eq('tournament_id', tournamentId),
    'groups.shift_load',
  ) as GroupCore[];
  const wanted = new Set(input.groupIds);
  const ms = input.minutes * 60_000;
  let shifted = 0;
  let skipped = 0;
  const names: string[] = [];
  for (const g of groups) {
    if (!wanted.has(g.id)) continue;
    if (!g.starts_at || g.status === 'running' || g.status === 'finished') {
      skipped += 1;
      continue;
    }
    const startsAt = new Date(new Date(g.starts_at).getTime() + ms).toISOString();
    const deadline = g.confirm_deadline ? new Date(new Date(g.confirm_deadline).getTime() + ms).toISOString() : null;
    const after = unwrap(
      await getDb()
        .from('groups')
        .update({ starts_at: startsAt, confirm_deadline: deadline })
        .eq('id', g.id)
        .eq('tournament_id', tournamentId)
        .select('id, stage_id, tournament_id, name, capacity, status, starts_at, map_name, confirm_deadline')
        .single(),
      'groups.shift',
    ) as GroupCore;
    await syncGroupMatches(after, stage, { recomputeTimes: true, postponed: true });
    shifted += 1;
    names.push(g.name);
  }
  if (shifted > 0) await audit(user, meta, 'stage.groups_shifted', 'stage', stageId, tournamentId, null, { minutes: input.minutes, groups: names });
  return { shifted, skipped };
}
