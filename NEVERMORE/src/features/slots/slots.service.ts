import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { numberField, readRpcOutcome, rpcFailure, stringField } from '@/lib/rpc-result.server';
import { notifyTeamlistChanged } from '@/features/telegram/telegram-bindings.service';
import { paidTeamIds } from '@/features/payments/payments.service';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { canEditTeam, canInTournament, canViewTeamContacts } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { listGroupMatches, loadGroupInTournament, toGroupSummary } from '@/features/stages/stages.service';
import { createTeam } from '@/features/teams/teams.service';
import type { GroupStatus, PanelGroupSummary, PanelMatch, SlotSource, StageStatus } from '@/features/stages/stages.types';
import type { TeamCaptain } from '@/features/teams/teams.types';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

export type BoardSlot = {
  id: string;
  slotNumber: number;
  source: SlotSource;
  confirmedAt: string | null;
  /** Пометка VIP (⭐): ставится здесь или в теме тимлиста «+v N» */
  isVip: boolean;
  /** За слот на этой стадии есть оплата (вкладка «Оплаты», только владельцу турнира) */
  paid: boolean;
  /** Прошла дальше (допуск в следующей стадии) или выбыла (группа сыграна, допуска нет) */
  progress: { kind: 'advanced'; stageName: string; stageId: string; qualificationId: string; registered: boolean } | { kind: 'out' } | null;
  overCapacity: boolean;
  team: {
    id: string;
    slug: string;
    name: string;
    tag: string;
    logoUrl: string | null;
    canEdit: boolean;
    /** null — контакты скрыты для этого пользователя */
    captains: TeamCaptain[] | null;
    hasCaptain: boolean;
    captainStartedBot: boolean;
  } | null;
};

export type GroupBoard = {
  tournament: { id: string; title: string; slug: string; ownerId: string };
  stage: { id: string; name: string; status: StageStatus; gamesCount: number; mapPreset: string | null; gameIntervalMinutes: number; gameMinutes: number | null };
  group: {
    id: string;
    name: string;
    capacity: number;
    status: GroupStatus;
    startsAt: string | null;
    mapName: string | null;
    confirmDeadline: string | null;
    /** Авторегистрация из чата занимает слоты с этого номера до вместимости */
    autoSlotFrom: number;
  };
  slots: BoardSlot[];
  /** Обложка: стадии, иначе шапка турнира */
  cover: string | null;
  /** Следующая стадия турнира — куда можно пропустить команду */
  nextStage: { id: string; name: string } | null;
  filled: number;
  confirmed: number;
  matches: PanelMatch[];
  siblings: PanelGroupSummary[];
  can: { editSlots: boolean; editStages: boolean; editResults: boolean; viewContacts: boolean };
};

type SlotRow = {
  id: string;
  slot_number: number;
  source: SlotSource;
  confirmed_at: string | null;
  is_vip: boolean;
  team_id: string | null;
  teams: {
    id: string;
    slug: string;
    name: string;
    tag: string;
    logo_path: string | null;
    created_by: string | null;
    team_captains: Array<{ id: string; username: string | null; telegram_user_id: number | null; is_primary: boolean }> | null;
  } | null;
};

export async function getGroupBoard(user: SessionUser, tournamentId: string, groupId: string): Promise<GroupBoard> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const group = await loadGroupInTournament(tournamentId, groupId);
  const db = getDb();
  const [tournament, stage, slotRows, matches, siblingRows, autoRow] = await Promise.all([
    getDb().from('tournaments').select('id, title, slug, owner_id, banner_path').eq('id', tournamentId).single(),
    getDb().from('stages').select('id, name, status, games_count, map_preset, game_interval_minutes, game_minutes, cover_path').eq('id', group.stage_id).single(),
    db
      .from('group_slots')
      .select('id, slot_number, source, confirmed_at, is_vip, team_id, teams(id, slug, name, tag, logo_path, created_by, team_captains(id, username, telegram_user_id, is_primary))')
      .eq('group_id', groupId)
      .order('slot_number'),
    listGroupMatches(groupId),
    db
      .from('groups')
      .select('id, name, position, capacity, status, starts_at, map_name, group_slots(team_id, confirmed_at)')
      .eq('stage_id', group.stage_id)
      .order('position'),
    db.from('groups').select('auto_slot_from').eq('id', groupId).single(),
  ]);
  const autoSlotFrom = (unwrap(autoRow, 'board.auto_slot') as { auto_slot_from: number }).auto_slot_from;
  // Прогресс команд: допуск в следующих стадиях (кто прошёл) и «выбыла» для сыгранной группы
  const laterStages = (
    unwrap(await db.from('stages').select('id, name, position').eq('tournament_id', tournamentId).order('position'), 'board.stages') as Array<{ id: string; name: string; position: number }>
  );
  const ownPosition = laterStages.find((x) => x.id === group.stage_id)?.position ?? 0;
  const after = laterStages.filter((x) => x.position > ownPosition);
  const teamIds = (unwrap(slotRows, 'board.slots_ids') as unknown as SlotRow[]).map((r) => r.team_id).filter((v): v is string => Boolean(v));
  const quals =
    after.length && teamIds.length
      ? (unwrap(
          await db.from('stage_qualifications').select('id, stage_id, team_id, status').in('stage_id', after.map((x) => x.id)).in('team_id', teamIds).in('status', ['admitted', 'registered', 'reserve']),
          'board.quals',
        ) as Array<{ id: string; stage_id: string; team_id: string; status: string }>)
      : [];
  const qualByTeam = new Map<string, { id: string; stage_id: string; status: string }>();
  for (const q of quals) {
    const prev = qualByTeam.get(q.team_id);
    const pos = after.find((x) => x.id === q.stage_id)?.position ?? 0;
    const prevPos = prev ? (after.find((x) => x.id === prev.stage_id)?.position ?? 0) : -1;
    if (pos > prevPos) qualByTeam.set(q.team_id, q);
  }
  const groupPlayed = group.status === 'finished';
  const paid = canInTournament(toActor(user), 'payments.manage', access.context) ? await paidTeamIds(group.stage_id, teamIds) : new Set<string>();
  const t = unwrap(tournament, 'board.tournament') as { id: string; title: string; slug: string; owner_id: string; banner_path: string | null };
  const s = unwrap(stage, 'board.stage') as {
    id: string;
    name: string;
    status: StageStatus;
    games_count: number;
    map_preset: string | null;
    game_interval_minutes: number;
    game_minutes: number | null;
    cover_path: string | null;
  };
  const rows = unwrap(slotRows, 'board.slots') as unknown as SlotRow[];
  const siblings = (unwrap(siblingRows, 'board.siblings') as unknown as Parameters<typeof toGroupSummary>[0][]).map(toGroupSummary);

  const actor = toActor(user);
  const viewContactsAll = canViewTeamContacts(actor, { createdBy: null, tournamentOwnerIds: [access.ownerId] });

  // Кто из капитанов уже запускал бота (для значка «связь»): по числовому ID из реестра tg_users
  const captainIds = rows.flatMap((r) => r.teams?.team_captains ?? []).map((c) => c.telegram_user_id).filter((v): v is number => typeof v === 'number');
  const started = new Set<number>();
  if (captainIds.length > 0) {
    const tg = unwrap(await db.from('tg_users').select('telegram_user_id').in('telegram_user_id', captainIds).eq('started_bot', true).eq('blocked_bot', false), 'board.tg') as Array<{ telegram_user_id: number }>;
    tg.forEach((r) => started.add(r.telegram_user_id));
  }

  const slots: BoardSlot[] = rows.map((r) => {
    const team = r.teams;
    const captains = team?.team_captains ?? [];
    const teamAccess = { createdBy: team?.created_by ?? null, tournamentOwnerIds: [access.ownerId] };
    const showContacts = viewContactsAll || (team ? canViewTeamContacts(actor, teamAccess) : false);
    return {
      id: r.id,
      slotNumber: r.slot_number,
      source: r.source,
      confirmedAt: r.confirmed_at,
      isVip: r.is_vip,
      paid: r.team_id ? paid.has(r.team_id) : false,
      progress: (() => {
        const q = r.team_id ? qualByTeam.get(r.team_id) : undefined;
        if (q) {
          const st = after.find((x) => x.id === q.stage_id);
          return { kind: 'advanced' as const, stageName: st?.name ?? 'следующая стадия', stageId: q.stage_id, qualificationId: q.id, registered: q.status === 'registered' };
        }
        return r.team_id && groupPlayed ? { kind: 'out' as const } : null;
      })(),
      overCapacity: r.slot_number > group.capacity,
      team: team
        ? {
            id: team.id,
            slug: team.slug,
            name: team.name,
            tag: team.tag,
            logoUrl: publicStorageUrl(team.logo_path),
            canEdit: canEditTeam(actor, teamAccess),
            captains: showContacts
              ? [...captains].sort((a, b) => Number(b.is_primary) - Number(a.is_primary)).map((c) => ({ id: c.id, username: c.username, telegramUserId: c.telegram_user_id, isPrimary: c.is_primary }))
              : null,
            hasCaptain: captains.length > 0,
            captainStartedBot: captains.some((c) => c.telegram_user_id !== null && started.has(c.telegram_user_id)),
          }
        : null,
    };
  });
  const taken = slots.filter((x) => x.team !== null);

  return {
    tournament: { id: t.id, title: t.title, slug: t.slug, ownerId: t.owner_id },
    stage: { id: s.id, name: s.name, status: s.status, gamesCount: s.games_count, mapPreset: s.map_preset, gameIntervalMinutes: s.game_interval_minutes, gameMinutes: s.game_minutes },
    group: {
      id: group.id,
      name: group.name,
      capacity: group.capacity,
      status: group.status,
      startsAt: group.starts_at,
      mapName: group.map_name,
      confirmDeadline: group.confirm_deadline,
      autoSlotFrom,
    },
    slots,
    cover: publicStorageUrl(s.cover_path ?? t.banner_path),
    nextStage: after[0] ? { id: after[0].id, name: after[0].name } : null,
    filled: taken.length,
    confirmed: taken.filter((x) => x.confirmedAt !== null).length,
    matches,
    siblings,
    can: {
      editSlots: canInTournament(actor, 'slots.edit', access.context),
      editStages: canInTournament(actor, 'stages.edit', access.context),
      editResults: canInTournament(actor, 'results.edit', access.context),
      viewContacts: viewContactsAll,
    },
  };
}

// ---------------------------------------------------------------------
// Действия со слотами — через атомарные RPC (этап 2), с аудитом
// ---------------------------------------------------------------------

const SLOT_ERRORS: Record<string, string> = {
  invalid_input: 'Неверный запрос',
  group_not_found: 'Группа не найдена',
  team_not_found: 'Команда не найдена',
  team_already_in_stage: 'Команда уже стоит в другой группе этой стадии',
  group_full: 'В группе нет свободных мест',
  slot_out_of_range: 'Номер слота вне допустимого диапазона',
  slot_taken: 'Этот слот уже занят — обновите страницу',
  slot_not_found: 'Слот не найден',
  slot_empty: 'Слот пустой',
  different_stage: 'Переносить можно только в группу этой же стадии',
};

function slotError(code: string, data: Record<string, unknown>): AppError {
  if (code === 'team_already_in_stage') {
    const groupName = stringField(data, 'group_name');
    if (groupName) return new AppError('validation', `Команда уже стоит в группе «${groupName}» этой стадии`);
  }
  return rpcFailure(code, SLOT_ERRORS, 'slots');
}

async function teamLabel(teamId: string | null): Promise<string | null> {
  if (!teamId) return null;
  const row = unwrapMaybe(await getDb().from('teams').select('name, tag').eq('id', teamId).maybeSingle(), 'slots.team_label') as { name: string; tag: string } | null;
  return row ? `[${row.tag}] ${row.name}` : null;
}

function auditSlot(user: SessionUser, meta: RequestMeta, action: string, tournamentId: string, objectId: string, after: Record<string, unknown>, before?: Record<string, unknown>) {
  return writeAudit({ actorUserId: user.id, actorRole: user.role, action, objectType: 'group_slot', objectId, tournamentId, before: before ?? null, after, ip: meta.ip, userAgent: meta.userAgent });
}

/** Вписать команду. Организатор может превысить вместимость (19/18) — результат сообщит о перевесе. */
export async function claimSlot(
  user: SessionUser,
  tournamentId: string,
  groupId: string,
  teamId: string,
  slotNumber: number | null,
  meta: RequestMeta,
): Promise<{ slotNumber: number; overflow: boolean; filled: number; capacity: number }> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  const group = await loadGroupInTournament(tournamentId, groupId);
  const outcome = readRpcOutcome(
    unwrap(
      await getDb().rpc('claim_slot', {
        p_group_id: groupId,
        p_team_id: teamId,
        p_source: 'manual',
        p_allow_overflow: true,
        p_actor: user.id,
        p_slot_number: slotNumber,
      }),
      'slots.claim',
    ),
    'slots.claim',
  );
  if (!outcome.ok) throw slotError(outcome.code, outcome.data);
  const result = {
    slotNumber: numberField(outcome.data, 'slot_number') ?? 0,
    overflow: outcome.data.overflow === true,
    filled: numberField(outcome.data, 'filled') ?? 0,
    capacity: numberField(outcome.data, 'capacity') ?? group.capacity,
  };
  await auditSlot(user, meta, 'slot.claimed', tournamentId, stringField(outcome.data, 'slot_id') ?? groupId, {
    group: group.name,
    team: await teamLabel(teamId),
    slot_number: result.slotNumber,
    overflow: result.overflow,
  });
  await notifyTeamlistChanged([groupId]);
  return result;
}

export async function quickCreateAndClaim(
  user: SessionUser,
  input: { tournamentId: string; groupId: string; name: string; tag: string; slotNumber: number | null },
  meta: RequestMeta,
): Promise<{ slotNumber: number; overflow: boolean }> {
  await requireTournamentAccess(user, input.tournamentId, 'slots.edit');
  await loadGroupInTournament(input.tournamentId, input.groupId);
  // Похожие команды пользователь уже видел в выдаче поиска; точный дубль всё равно отклоняется
  const team = await createTeam(user, { name: input.name, tag: input.tag, aliases: '', note: null, confirmNew: true }, meta);
  return claimSlot(user, input.tournamentId, input.groupId, team.id, input.slotNumber, meta);
}

export async function releaseSlot(user: SessionUser, tournamentId: string, groupId: string, slotId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  const group = await loadGroupInTournament(tournamentId, groupId);
  const outcome = readRpcOutcome(unwrap(await getDb().rpc('release_slot', { p_group_id: groupId, p_slot_id: slotId }), 'slots.release'), 'slots.release');
  if (!outcome.ok) throw slotError(outcome.code, outcome.data);
  const teamId = stringField(outcome.data, 'team_id');
  if (teamId) {
    await auditSlot(user, meta, 'slot.released', tournamentId, slotId, { group: group.name, slot_number: numberField(outcome.data, 'slot_number') }, { team: await teamLabel(teamId) });
    await notifyTeamlistChanged([groupId]);
  }
}

export async function replaceSlotTeam(user: SessionUser, tournamentId: string, groupId: string, slotId: string, teamId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  const group = await loadGroupInTournament(tournamentId, groupId);
  const outcome = readRpcOutcome(
    unwrap(await getDb().rpc('replace_slot_team', { p_group_id: groupId, p_slot_id: slotId, p_team_id: teamId, p_actor: user.id }), 'slots.replace'),
    'slots.replace',
  );
  if (!outcome.ok) throw slotError(outcome.code, outcome.data);
  await auditSlot(
    user,
    meta,
    'slot.replaced',
    tournamentId,
    slotId,
    { group: group.name, slot_number: numberField(outcome.data, 'slot_number'), team: await teamLabel(teamId) },
    { team: await teamLabel(stringField(outcome.data, 'old_team_id')) },
  );
  await notifyTeamlistChanged([groupId]);
}

export async function moveSlot(
  user: SessionUser,
  tournamentId: string,
  groupId: string,
  slotId: string,
  toGroupId: string,
  toSlotNumber: number | null,
  meta: RequestMeta,
): Promise<{ slotNumber: number; swapped: boolean }> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  const from = await loadGroupInTournament(tournamentId, groupId);
  const to = await loadGroupInTournament(tournamentId, toGroupId);
  const outcome = readRpcOutcome(
    unwrap(
      await getDb().rpc('move_slot', {
        p_from_group_id: groupId,
        p_slot_id: slotId,
        p_to_group_id: toGroupId,
        p_to_slot_number: toSlotNumber,
        p_allow_overflow: true,
      }),
      'slots.move',
    ),
    'slots.move',
  );
  if (!outcome.ok) throw slotError(outcome.code, outcome.data);
  const result = { slotNumber: numberField(outcome.data, 'slot_number') ?? 0, swapped: outcome.data.swapped === true };
  await auditSlot(user, meta, 'slot.moved', tournamentId, slotId, { from: from.name, to: to.name, slot_number: result.slotNumber, swapped: result.swapped });
  await notifyTeamlistChanged([groupId, toGroupId]);
  return result;
}

export async function setSlotVip(user: SessionUser, tournamentId: string, groupId: string, slotId: string, vip: boolean, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const updated = unwrap(
    await getDb().from('group_slots').update({ is_vip: vip }).eq('id', slotId).eq('group_id', groupId).not('team_id', 'is', null).select('id, slot_number'),
    'slots.vip',
  ) as Array<{ id: string; slot_number: number }>;
  if (updated.length === 0) throw new AppError('not_found', 'Слот не найден или пустой');
  await auditSlot(user, meta, vip ? 'slot.vip_on' : 'slot.vip_off', tournamentId, slotId, { slot_number: updated[0]?.slot_number });
  await notifyTeamlistChanged([groupId]);
}

export async function setSlotConfirmed(user: SessionUser, tournamentId: string, groupId: string, slotId: string, confirmed: boolean, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  await loadGroupInTournament(tournamentId, groupId);
  const updated = unwrap(
    await getDb()
      .from('group_slots')
      .update({ confirmed_at: confirmed ? new Date().toISOString() : null })
      .eq('id', slotId)
      .eq('group_id', groupId)
      .not('team_id', 'is', null)
      .select('id, slot_number'),
    'slots.confirm',
  ) as Array<{ id: string; slot_number: number }>;
  if (updated.length === 0) throw new AppError('not_found', 'Слот не найден или пустой');
  await auditSlot(user, meta, confirmed ? 'slot.confirmed' : 'slot.unconfirmed', tournamentId, slotId, { slot_number: updated[0]?.slot_number });
  await notifyTeamlistChanged([groupId]);
}
