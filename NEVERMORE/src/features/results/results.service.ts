import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { numberField, readRpcOutcome, rpcFailure } from '@/lib/rpc-result.server';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { canInTournament } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadTournamentPoints } from '@/features/points/points.service';
import { listGroupMatches, loadGroupInTournament } from '@/features/stages/stages.service';
import { parsePointsSnapshot, snapshotToConfig, type PointsConfig } from '@/features/results/points.config';
import { computeStandings, type GameResultRow, type Standings } from '@/features/results/standings.calculator';
import { SAVE_RESULTS_ERRORS, validateGameRows, type DraftResultRow } from '@/features/results/results.validation';
import type { PanelMatch, StageStatus } from '@/features/stages/stages.types';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

export type ResultsTeam = { id: string; name: string; tag: string; logoUrl: string | null; slotNumber: number | null };

export type ResultsGame = PanelMatch & { rows: GameResultRow[]; note: string | null };

export type RevisionItem = {
  revision: number;
  kind: 'save' | 'rollback';
  createdAt: string;
  author: string | null;
  note: string | null;
  afterFinal: boolean;
  rolledBackTo: number | null;
};

export type StandingsSource = { config: PointsConfig; provisional: boolean; sourceLabel: string; snapshotAt: string | null };

export type ResultsBoard = {
  tournament: { id: string; title: string };
  stage: { id: string; name: string; status: StageStatus; gamesCount: number };
  group: { id: string; name: string; capacity: number; manualOrder: string[] };
  teams: ResultsTeam[];
  games: ResultsGame[];
  revisions: Record<string, RevisionItem[]>;
  standings: Standings;
  standingsSource: StandingsSource;
  maxTeamKills: number;
  canEdit: boolean;
};

/** Очки для таблицы стадии: снимок, если стадия стартовала; иначе текущие настройки турнира (предварительно). */
export async function loadStageStandingsSource(tournamentId: string, stageId: string): Promise<StandingsSource & { maxTeamKills: number }> {
  const stage = unwrapMaybe(
    await getDb().from('stages').select('points_snapshot, points_snapshot_at').eq('id', stageId).eq('tournament_id', tournamentId).maybeSingle(),
    'results.stage_snapshot',
  ) as { points_snapshot: unknown; points_snapshot_at: string | null } | null;
  const points = await loadTournamentPoints(tournamentId);
  const snapshot = stage ? parsePointsSnapshot(stage.points_snapshot) : null;
  if (snapshot) {
    return {
      config: snapshotToConfig(snapshot),
      provisional: false,
      sourceLabel: snapshot.templateName ?? 'Снимок стадии',
      snapshotAt: stage?.points_snapshot_at ?? snapshot.takenAt,
      maxTeamKills: points.maxTeamKills,
    };
  }
  return { config: points.config, provisional: true, sourceLabel: points.sourceLabel, snapshotAt: null, maxTeamKills: points.maxTeamKills };
}

type ResultRow = { match_id: string; team_id: string; place: number | null; kills: number; absent: boolean };

export async function getResultsBoard(user: SessionUser, tournamentId: string, groupId: string): Promise<ResultsBoard> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const group = await loadGroupInTournament(tournamentId, groupId);
  const db = getDb();
  const [tRes, sRes, gRes, slotsRes, matches, source] = await Promise.all([
    db.from('tournaments').select('id, title').eq('id', tournamentId).single(),
    db.from('stages').select('id, name, status, games_count').eq('id', group.stage_id).single(),
    db.from('groups').select('manual_order').eq('id', groupId).single(),
    db.from('group_slots').select('slot_number, team_id, teams(id, name, tag, logo_path)').eq('group_id', groupId).not('team_id', 'is', null).order('slot_number'),
    listGroupMatches(groupId),
    loadStageStandingsSource(tournamentId, group.stage_id),
  ]);
  const t = unwrap(tRes, 'results.tournament') as { id: string; title: string };
  const s = unwrap(sRes, 'results.stage') as { id: string; name: string; status: StageStatus; games_count: number };
  const manualOrder = ((unwrap(gRes, 'results.group') as { manual_order: string[] | null }).manual_order ?? []).filter(Boolean);
  const slotRows = unwrap(slotsRes, 'results.slots') as unknown as Array<{
    slot_number: number;
    team_id: string;
    teams: { id: string; name: string; tag: string; logo_path: string | null } | null;
  }>;

  const matchIds = matches.map((m) => m.id);
  const [resultRows, matchNotes, revisionRows] = matchIds.length
    ? await Promise.all([
        db.from('game_results').select('match_id, team_id, place, kills, absent').in('match_id', matchIds),
        db.from('matches').select('id, results_note').in('id', matchIds),
        db
          .from('result_revisions')
          .select('match_id, revision, kind, created_at, note, after_final, rolled_back_to, app_users(username)')
          .in('match_id', matchIds)
          .order('revision', { ascending: false })
          .limit(500),
      ])
    : [null, null, null];
  const results = resultRows ? (unwrap(resultRows, 'results.rows') as ResultRow[]) : [];
  const notes = new Map(matchNotes ? (unwrap(matchNotes, 'results.notes') as Array<{ id: string; results_note: string | null }>).map((n) => [n.id, n.results_note]) : []);
  const revisions: Record<string, RevisionItem[]> = {};
  if (revisionRows) {
    const rows = unwrap(revisionRows, 'results.revisions') as unknown as Array<{
      match_id: string;
      revision: number;
      kind: 'save' | 'rollback';
      created_at: string;
      note: string | null;
      after_final: boolean;
      rolled_back_to: number | null;
      app_users: { username: string } | null;
    }>;
    for (const r of rows) {
      (revisions[r.match_id] ??= []).push({
        revision: r.revision,
        kind: r.kind,
        createdAt: r.created_at,
        author: r.app_users?.username ?? null,
        note: r.note,
        afterFinal: r.after_final,
        rolledBackTo: r.rolled_back_to,
      });
    }
  }

  // Команды таблицы: текущие слоты + прежние участники игр (после замены их результаты остаются)
  const teams: ResultsTeam[] = slotRows
    .filter((r) => r.teams)
    .map((r) => ({
      id: r.team_id,
      name: r.teams?.name ?? '',
      tag: r.teams?.tag ?? '',
      logoUrl: publicStorageUrl(r.teams?.logo_path ?? null),
      slotNumber: r.slot_number,
    }));
  const known = new Set(teams.map((x) => x.id));
  const formerIds = [...new Set(results.map((r) => r.team_id).filter((id) => !known.has(id)))];
  if (formerIds.length > 0) {
    const former = unwrap(await db.from('teams').select('id, name, tag, logo_path').in('id', formerIds), 'results.former') as Array<{
      id: string;
      name: string;
      tag: string;
      logo_path: string | null;
    }>;
    for (const f of former) teams.push({ id: f.id, name: f.name, tag: f.tag, logoUrl: publicStorageUrl(f.logo_path), slotNumber: null });
  }

  const games: ResultsGame[] = matches.map((m) => ({
    ...m,
    note: notes.get(m.id) ?? null,
    rows: results.filter((r) => r.match_id === m.id).map((r) => ({ teamId: r.team_id, place: r.place, kills: r.kills, absent: r.absent })),
  }));

  const standings = computeStandings(
    teams.map((x) => x.id),
    games.filter((g) => g.resultsRevision > 0).map((g) => ({ gameNumber: g.gameNumber, rows: g.rows })),
    source.config,
    manualOrder,
  );

  return {
    tournament: t,
    stage: { id: s.id, name: s.name, status: s.status, gamesCount: s.games_count },
    group: { id: group.id, name: group.name, capacity: group.capacity, manualOrder },
    teams,
    games,
    revisions,
    standings,
    standingsSource: { config: source.config, provisional: source.provisional, sourceLabel: source.sourceLabel, snapshotAt: source.snapshotAt },
    maxTeamKills: source.maxTeamKills,
    canEdit: canInTournament(toActor(user), 'results.edit', access.context),
  };
}

async function loadMatchInGroup(groupId: string, matchId: string) {
  const row = unwrapMaybe(
    await getDb()
      .from('matches')
      .select('id, group_id, game_number, results_revision, finalized_revision, finalize_count')
      .eq('id', matchId)
      .eq('group_id', groupId)
      .maybeSingle(),
    'results.match',
  ) as { id: string; group_id: string; game_number: number; results_revision: number; finalized_revision: number | null; finalize_count: number } | null;
  if (!row) throw new AppError('not_found', 'Игра не найдена');
  return row;
}

async function requiredTeamIds(groupId: string): Promise<string[]> {
  const rows = unwrap(await getDb().from('group_slots').select('team_id').eq('group_id', groupId).not('team_id', 'is', null), 'results.required') as Array<{ team_id: string }>;
  return rows.map((r) => r.team_id);
}

export type SaveResultsInput = { matchId: string; expectedRevision: number; note: string | null; rows: DraftResultRow[] };

export async function saveGameResults(user: SessionUser, tournamentId: string, groupId: string, input: SaveResultsInput, meta: RequestMeta) {
  await requireTournamentAccess(user, tournamentId, 'results.edit');
  const group = await loadGroupInTournament(tournamentId, groupId);
  const match = await loadMatchInGroup(groupId, input.matchId);
  const { maxTeamKills } = await loadTournamentPoints(tournamentId);
  const validated = validateGameRows(input.rows, { requiredTeamIds: await requiredTeamIds(groupId), maxTeamKills });
  if (!validated.ok) return { ok: false as const, rowErrors: validated.rowErrors, formError: validated.formError };

  const outcome = readRpcOutcome(
    unwrap(
      await getDb().rpc('save_game_results', {
        p_match_id: match.id,
        p_rows: validated.rows.map((r) => ({ team_id: r.teamId, place: r.place, kills: r.kills, absent: r.absent })),
        p_expected_revision: input.expectedRevision,
        p_note: input.note,
        p_actor: user.id,
        p_kind: 'save',
      }),
      'results.save',
    ),
    'results.save',
  );
  if (!outcome.ok) throw rpcFailure(outcome.code, SAVE_RESULTS_ERRORS, 'results.save');
  const revision = numberField(outcome.data, 'revision') ?? match.results_revision + 1;
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: outcome.data.after_final === true ? 'results.corrected_after_publish' : 'results.saved',
    objectType: 'match',
    objectId: match.id,
    tournamentId,
    after: { group: group.name, game: match.game_number, revision, rows: validated.rows.length },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { ok: true as const, revision, afterFinal: outcome.data.after_final === true };
}

/** Откат: строки выбранной ревизии сохраняются новой ревизией (история не переписывается). */
export async function rollbackGameResults(
  user: SessionUser,
  tournamentId: string,
  groupId: string,
  input: { matchId: string; revision: number; expectedRevision: number },
  meta: RequestMeta,
): Promise<number> {
  await requireTournamentAccess(user, tournamentId, 'results.edit');
  const match = await loadMatchInGroup(groupId, input.matchId);
  const target = unwrapMaybe(
    await getDb().from('result_revisions').select('rows').eq('match_id', match.id).eq('revision', input.revision).maybeSingle(),
    'results.rollback_source',
  ) as { rows: Array<{ team_id: string; place: number | null; kills: number; absent: boolean }> } | null;
  if (!target) throw new AppError('not_found', 'Ревизия не найдена');
  // Команды, вписанные после этой ревизии, добавляются как «не играли»
  const present = new Set(target.rows.map((r) => r.team_id));
  const rows = [
    ...target.rows,
    ...(await requiredTeamIds(groupId)).filter((id) => !present.has(id)).map((team_id) => ({ team_id, place: null, kills: 0, absent: true })),
  ];
  const outcome = readRpcOutcome(
    unwrap(
      await getDb().rpc('save_game_results', {
        p_match_id: match.id,
        p_rows: rows,
        p_expected_revision: input.expectedRevision,
        p_note: `Откат к ревизии ${input.revision}`,
        p_actor: user.id,
        p_kind: 'rollback',
        p_rolled_back_to: input.revision,
      }),
      'results.rollback',
    ),
    'results.rollback',
  );
  if (!outcome.ok) throw rpcFailure(outcome.code, SAVE_RESULTS_ERRORS, 'results.rollback');
  const revision = numberField(outcome.data, 'revision') ?? 0;
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'results.rolled_back',
    objectType: 'match',
    objectId: match.id,
    tournamentId,
    after: { game: match.game_number, to_revision: input.revision, new_revision: revision },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return revision;
}

/**
 * Публикация игры: зрители видят ровно опубликованную ревизию. Правки после публикации
 * видны только в панели, пока судья не опубликует исправление (тогда — пометка «обновлено»).
 */
export async function setGamePublished(
  user: SessionUser,
  tournamentId: string,
  groupId: string,
  input: { matchId: string; publish: boolean; revision: number },
  meta: RequestMeta,
): Promise<{ firstPublish: boolean }> {
  await requireTournamentAccess(user, tournamentId, 'results.edit');
  const match = await loadMatchInGroup(groupId, input.matchId);
  if (input.publish) {
    if (match.results_revision === 0) throw new AppError('validation', 'Сначала сохраните результаты игры');
    if (match.results_revision !== input.revision) throw new AppError('conflict', 'Результаты изменились — обновите страницу и проверьте перед публикацией');
    if (match.finalized_revision === match.results_revision) return { firstPublish: false };
    const updated = unwrap(
      await getDb()
        .from('matches')
        .update({ finalized_revision: input.revision, finalized_at: new Date().toISOString(), finalize_count: match.finalize_count + 1 })
        .eq('id', match.id)
        .eq('results_revision', input.revision)
        .eq('finalize_count', match.finalize_count)
        .select('id'),
      'results.publish',
    ) as Array<{ id: string }>;
    if (updated.length === 0) throw new AppError('conflict', 'Результаты изменились — обновите страницу');
  } else {
    unwrap(await getDb().from('matches').update({ finalized_revision: null, finalized_at: null }).eq('id', match.id), 'results.unpublish');
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: input.publish ? (match.finalize_count > 0 ? 'results.republished' : 'results.published') : 'results.unpublished',
    objectType: 'match',
    objectId: match.id,
    tournamentId,
    after: { game: match.game_number, revision: input.publish ? input.revision : null },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { firstPublish: input.publish && match.finalize_count === 0 };
}

/** Решение судьи для неразрешённых ничьих: порядок команд, первые выше. */
export async function setManualOrder(user: SessionUser, tournamentId: string, groupId: string, teamIds: string[], meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'results.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const allowed = new Set(await requiredTeamIds(groupId));
  const results = unwrap(await getDb().from('game_results').select('team_id').eq('group_id', groupId), 'results.order_teams') as Array<{ team_id: string }>;
  results.forEach((r) => allowed.add(r.team_id));
  const order = [...new Set(teamIds)].filter((id) => allowed.has(id));
  unwrap(await getDb().from('groups').update({ manual_order: order }).eq('id', groupId).eq('tournament_id', tournamentId), 'results.manual_order');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'results.manual_tiebreak',
    objectType: 'group',
    objectId: groupId,
    tournamentId,
    after: { order },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}
