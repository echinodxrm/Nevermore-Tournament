import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { normalizeName, uniqueSlug } from '@/lib/slug.helpers';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { processUploadedImage } from '@/lib/image-processing.server';
import { removePublicImage, uploadPublicImage } from '@/lib/storage-upload.server';
import { groupsOfTeam, notifyTeamlistChanged } from '@/features/telegram/telegram-bindings.service';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can, canDeleteTeam, canEditTeam, canViewTeamContacts } from '@/features/roles/permissions.policy';
import { listAccessibleTournamentIds, requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadGroupInTournament } from '@/features/stages/stages.service';
import { findDuplicateCandidates, parseAliasList, type TeamCandidate } from '@/features/teams/team-matching.helpers';
import type { DuplicateHint, PanelTeamCard, PanelTeamHistoryItem, PanelTeamListItem, TeamCaptain, TeamPickItem } from '@/features/teams/teams.types';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

export const TEAMS_PAGE_SIZE = 30;

type TeamRow = {
  id: string;
  slug: string;
  name: string;
  tag: string;
  logo_path: string | null;
  created_at: string;
  team_aliases: Array<{ alias: string }> | null;
};

const LIST_COLUMNS = 'id, slug, name, tag, logo_path, created_at, team_aliases(alias)';

function toListItem(r: TeamRow): PanelTeamListItem {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    tag: r.tag,
    logoUrl: publicStorageUrl(r.logo_path),
    aliases: (r.team_aliases ?? []).map((a) => a.alias),
    createdAt: r.created_at,
  };
}

/** Ошибка «похоже на существующие команды»: действие показывает список и просит подтвердить. */
export class DuplicateTeamError extends AppError {
  readonly hints: DuplicateHint[];
  constructor(hints: DuplicateHint[]) {
    const list = hints
      .slice(0, 5)
      .map((h) => `${h.name} [${h.tag}]`)
      .join(', ');
    super('conflict', `Похоже на существующие команды: ${list}. Если это другая команда, отметьте «Это новая команда» и сохраните ещё раз.`);
    this.hints = hints;
  }
}

export async function listTeams(user: SessionUser, params: { q: string; page: number }): Promise<{ items: PanelTeamListItem[]; total: number; page: number; pageSize: number }> {
  if (!can(toActor(user), 'panel.enter')) throw new AppError('forbidden');
  const db = getDb();
  const q = normalizeName(params.q);
  if (q) {
    const found = unwrap(await db.rpc('search_teams', { p_query: q, p_limit: 50 }), 'teams.search') as Array<{ id: string }>;
    if (found.length === 0) return { items: [], total: 0, page: 1, pageSize: TEAMS_PAGE_SIZE };
    const rows = unwrap(await db.from('teams').select(LIST_COLUMNS).in('id', found.map((f) => f.id)), 'teams.search_rows') as unknown as TeamRow[];
    const order = new Map(found.map((f, i) => [f.id, i]));
    rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    return { items: rows.map(toListItem), total: rows.length, page: 1, pageSize: TEAMS_PAGE_SIZE };
  }
  const from = (params.page - 1) * TEAMS_PAGE_SIZE;
  const res = await db.from('teams').select(LIST_COLUMNS, { count: 'exact' }).order('name').range(from, from + TEAMS_PAGE_SIZE - 1);
  const rows = unwrap(res, 'teams.list') as unknown as TeamRow[];
  return { items: rows.map(toListItem), total: res.count ?? rows.length, page: params.page, pageSize: TEAMS_PAGE_SIZE };
}

// ---------------------------------------------------------------------
// Права на карточку: кто автор и в чьих турнирах команда стоит в слоте
// ---------------------------------------------------------------------

type SlotHistoryRow = {
  slot_number: number;
  groups: {
    id: string;
    name: string;
    stages: { name: string; position: number } | null;
    tournaments: { id: string; title: string; owner_id: string; publish_status: string; is_visible: boolean; starts_at: string | null } | null;
  } | null;
};

async function loadTeamSlots(teamId: string): Promise<SlotHistoryRow[]> {
  return unwrap(
    await getDb()
      .from('group_slots')
      .select('slot_number, groups!inner(id, name, stages(name, position), tournaments(id, title, owner_id, publish_status, is_visible, starts_at))')
      .eq('team_id', teamId)
      .limit(500),
    'teams.slots',
  ) as unknown as SlotHistoryRow[];
}

export type TeamAccessInfo = { createdBy: string | null; tournamentOwnerIds: string[] };

export async function loadTeamAccessInfo(teamId: string): Promise<TeamAccessInfo & { name: string; tag: string; logoPath: string | null }> {
  const team = unwrapMaybe(
    await getDb().from('teams').select('id, name, tag, logo_path, created_by').eq('id', teamId).maybeSingle(),
    'teams.access',
  ) as { id: string; name: string; tag: string; logo_path: string | null; created_by: string | null } | null;
  if (!team) throw new AppError('not_found', 'Команда не найдена');
  const slots = await loadTeamSlots(teamId);
  const owners = [...new Set(slots.map((s) => s.groups?.tournaments?.owner_id).filter((v): v is string => typeof v === 'string'))];
  return { createdBy: team.created_by, tournamentOwnerIds: owners, name: team.name, tag: team.tag, logoPath: team.logo_path };
}

async function requireTeamEditor(user: SessionUser, teamId: string) {
  const info = await loadTeamAccessInfo(teamId);
  if (!canEditTeam(toActor(user), info)) throw new AppError('forbidden', 'Карточку меняют владелец платформы, автор карточки и организатор турнира, где играет команда');
  return info;
}

export async function getTeamCard(user: SessionUser, teamId: string): Promise<PanelTeamCard> {
  const actor = toActor(user);
  if (!can(actor, 'panel.enter')) throw new AppError('forbidden');
  const row = unwrapMaybe(
    await getDb()
      .from('teams')
      .select(`${LIST_COLUMNS}, note, created_by, app_users!teams_created_by_fkey(username), team_captains(id, username, telegram_user_id, is_primary)`)
      .eq('id', teamId)
      .maybeSingle(),
    'teams.card',
  ) as unknown as
    | (TeamRow & {
        note: string | null;
        created_by: string | null;
        app_users: { username: string } | null;
        team_captains: Array<{ id: string; username: string | null; telegram_user_id: number | null; is_primary: boolean }> | null;
      })
    | null;
  if (!row) throw new AppError('not_found', 'Команда не найдена');

  const slots = await loadTeamSlots(teamId);
  const ownerIds = [...new Set(slots.map((s) => s.groups?.tournaments?.owner_id).filter((v): v is string => typeof v === 'string'))];
  const access = { createdBy: row.created_by, tournamentOwnerIds: ownerIds };
  const showContacts = canViewTeamContacts(actor, access);

  // История: только турниры, доступные пользователю, или опубликованные (черновики чужих турниров не раскрываются)
  const accessible = await listAccessibleTournamentIds(user);
  const history: PanelTeamHistoryItem[] = slots
    .filter((s) => {
      const t = s.groups?.tournaments;
      if (!t) return false;
      return accessible === 'all' || accessible.includes(t.id) || (t.publish_status === 'published' && t.is_visible);
    })
    .sort((a, b) => (b.groups?.tournaments?.starts_at ?? '').localeCompare(a.groups?.tournaments?.starts_at ?? '') || (a.groups?.stages?.position ?? 0) - (b.groups?.stages?.position ?? 0))
    .map((s) => ({
      tournamentId: s.groups?.tournaments?.id ?? '',
      tournamentTitle: s.groups?.tournaments?.title ?? '',
      stageName: s.groups?.stages?.name ?? '',
      groupId: s.groups?.id ?? '',
      groupName: s.groups?.name ?? '',
      slotNumber: s.slot_number,
    }));

  const captains: TeamCaptain[] | null = showContacts
    ? [...(row.team_captains ?? [])]
        .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
        .map((c) => ({ id: c.id, username: c.username, telegramUserId: c.telegram_user_id, isPrimary: c.is_primary }))
    : null;

  return {
    ...toListItem(row),
    note: canEditTeam(actor, access) ? row.note : null,
    logoPath: row.logo_path,
    createdByUsername: showContacts ? (row.app_users?.username ?? null) : null,
    canEdit: canEditTeam(actor, access),
    canDelete: canDeleteTeam(actor, { createdBy: row.created_by }),
    captains,
    history,
  };
}

// ---------------------------------------------------------------------
// Создание и изменение
// ---------------------------------------------------------------------

export type TeamFields = { name: string; tag: string; aliases: string; note: string | null; confirmNew: boolean };

/** Кандидаты в дубли: тот же тег, начало названия, совпадение с алиасами. */
async function loadDuplicateCandidates(nameNorm: string, tagNorm: string, aliasesNorm: string[]): Promise<TeamCandidate[]> {
  const db = getDb();
  // Нормализованные строки содержат только буквы, цифры и пробелы; лишнее вычищается ещё раз,
  // значения в фильтре PostgREST берутся в кавычки
  const clean = (s: string) => s.replace(/[^\p{L}\p{N} ]/gu, '');
  const prefix = clean(nameNorm).slice(0, 3);
  const ids = new Set<string>();
  const byName = unwrap(
    await db
      .from('teams')
      .select('id')
      .or(`name_normalized.ilike."${prefix}%",tag_normalized.eq."${clean(tagNorm)}"`)
      .limit(200),
    'teams.dup_candidates',
  ) as Array<{ id: string }>;
  byName.forEach((r) => ids.add(r.id));
  const searched = unwrap(await db.rpc('search_teams', { p_query: nameNorm, p_limit: 20 }), 'teams.dup_search') as Array<{ id: string }>;
  searched.forEach((r) => ids.add(r.id));
  const aliasKeys = [nameNorm, ...aliasesNorm].filter(Boolean);
  if (aliasKeys.length > 0) {
    const aliasHits = unwrap(await db.from('team_aliases').select('team_id').in('alias_normalized', aliasKeys).limit(100), 'teams.dup_alias') as Array<{ team_id: string }>;
    aliasHits.forEach((r) => ids.add(r.team_id));
  }
  if (ids.size === 0) return [];
  const rows = unwrap(
    await db.from('teams').select('id, name, tag, name_normalized, tag_normalized, team_aliases(alias_normalized)').in('id', [...ids].slice(0, 300)),
    'teams.dup_rows',
  ) as Array<{ id: string; name: string; tag: string; name_normalized: string; tag_normalized: string; team_aliases: Array<{ alias_normalized: string }> | null }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    tag: r.tag,
    nameNormalized: r.name_normalized,
    tagNormalized: r.tag_normalized,
    aliasesNormalized: (r.team_aliases ?? []).map((a) => a.alias_normalized),
  }));
}

function prepareFields(fields: Pick<TeamFields, 'name' | 'tag' | 'aliases'>) {
  const name = fields.name.replace(/\s+/g, ' ').trim();
  const tag = fields.tag.replace(/\s+/g, ' ').trim();
  const nameNorm = normalizeName(name);
  const tagNorm = normalizeName(tag);
  if (!nameNorm) throw new AppError('validation', 'Проверьте поля', { name: 'В названии нужны буквы или цифры' });
  if (!tagNorm) throw new AppError('validation', 'Проверьте поля', { tag: 'В теге нужны буквы или цифры' });
  const aliases = parseAliasList(fields.aliases, normalizeName);
  if (!aliases.ok) throw new AppError('validation', 'Проверьте поля', { aliases: aliases.error });
  const aliasRows = aliases.value
    .map((alias) => ({ alias, alias_normalized: normalizeName(alias) }))
    .filter((a) => a.alias_normalized && a.alias_normalized !== nameNorm);
  return { name, tag, nameNorm, tagNorm, aliasRows };
}

async function checkDuplicates(prepared: ReturnType<typeof prepareFields>, confirmNew: boolean, excludeId?: string): Promise<void> {
  const candidates = await loadDuplicateCandidates(prepared.nameNorm, prepared.tagNorm, prepared.aliasRows.map((a) => a.alias_normalized));
  const matches = findDuplicateCandidates(
    { nameNormalized: prepared.nameNorm, tagNormalized: prepared.tagNorm, aliasesNormalized: prepared.aliasRows.map((a) => a.alias_normalized), excludeId },
    candidates,
  );
  const exact = matches.find((m) => m.reason === 'same_name');
  if (exact) {
    throw new AppError('validation', 'Такая команда уже есть в библиотеке', { name: `Уже есть: ${exact.candidate.name} [${exact.candidate.tag}]` });
  }
  if (!confirmNew && matches.length > 0) {
    throw new DuplicateTeamError(matches.map((m) => ({ id: m.candidate.id, name: m.candidate.name, tag: m.candidate.tag, reason: m.reason })));
  }
}

export async function createTeam(user: SessionUser, fields: TeamFields, meta: RequestMeta): Promise<{ id: string; slug: string }> {
  if (!can(toActor(user), 'team_library.edit')) throw new AppError('forbidden', 'Команды в библиотеку добавляют владелец платформы и организаторы');
  const prepared = prepareFields(fields);
  await checkDuplicates(prepared, fields.confirmNew);
  const db = getDb();
  const created = unwrap(
    await db
      .from('teams')
      .insert({
        slug: uniqueSlug(prepared.name, 'team'),
        name: prepared.name,
        name_normalized: prepared.nameNorm,
        tag: prepared.tag,
        tag_normalized: prepared.tagNorm,
        note: fields.note,
        created_by: user.id,
      })
      .select('id, slug')
      .single(),
    'teams.create',
  ) as { id: string; slug: string };
  if (prepared.aliasRows.length > 0) {
    unwrap(await db.from('team_aliases').insert(prepared.aliasRows.map((a) => ({ ...a, team_id: created.id }))), 'teams.create_aliases');
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'team.created',
    objectType: 'team',
    objectId: created.id,
    after: { name: prepared.name, tag: prepared.tag, aliases: prepared.aliasRows.map((a) => a.alias) },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return created;
}

export async function updateTeam(user: SessionUser, teamId: string, fields: TeamFields, meta: RequestMeta): Promise<void> {
  const info = await requireTeamEditor(user, teamId);
  const prepared = prepareFields(fields);
  await checkDuplicates(prepared, fields.confirmNew, teamId);
  const db = getDb();
  unwrap(
    await db
      .from('teams')
      .update({ name: prepared.name, name_normalized: prepared.nameNorm, tag: prepared.tag, tag_normalized: prepared.tagNorm, note: fields.note })
      .eq('id', teamId),
    'teams.update',
  );
  unwrap(await db.from('team_aliases').delete().eq('team_id', teamId), 'teams.clear_aliases');
  if (prepared.aliasRows.length > 0) {
    unwrap(await db.from('team_aliases').insert(prepared.aliasRows.map((a) => ({ ...a, team_id: teamId }))), 'teams.update_aliases');
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'team.updated',
    objectType: 'team',
    objectId: teamId,
    before: { name: info.name, tag: info.tag },
    after: { name: prepared.name, tag: prepared.tag, aliases: prepared.aliasRows.map((a) => a.alias) },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });  // Название и тег видны в опубликованных списках — обновляем их
  if (info.name !== prepared.name || info.tag !== prepared.tag) await notifyTeamlistChanged(await groupsOfTeam(teamId));
}

export type CaptainsInput = {
  primaryUsername: string | null;
  primaryTelegramId: number | null;
  extraUsername: string | null;
  extraTelegramId: number | null;
};

/**
 * Основной и дополнительный капитан. Если @username не изменился, а ID в форме пустой,
 * сохраняется ранее известный Telegram ID (его мог записать бот после /start).
 */
export async function setTeamCaptains(user: SessionUser, teamId: string, input: CaptainsInput, meta: RequestMeta): Promise<void> {
  await requireTeamEditor(user, teamId);
  const db = getDb();
  const before = unwrap(
    await db.from('team_captains').select('id, username, telegram_user_id, is_primary').eq('team_id', teamId),
    'teams.captains_before',
  ) as Array<{ id: string; username: string | null; telegram_user_id: number | null; is_primary: boolean }>;
  const keepId = (username: string | null, id: number | null): number | null => {
    if (id !== null || !username) return id;
    return before.find((c) => c.username?.toLowerCase() === username.toLowerCase())?.telegram_user_id ?? null;
  };
  const rows: Array<{ team_id: string; username: string | null; telegram_user_id: number | null; is_primary: boolean }> = [];
  if (input.primaryUsername || input.primaryTelegramId) {
    rows.push({ team_id: teamId, username: input.primaryUsername, telegram_user_id: keepId(input.primaryUsername, input.primaryTelegramId), is_primary: true });
  }
  if (input.extraUsername || input.extraTelegramId) {
    rows.push({ team_id: teamId, username: input.extraUsername, telegram_user_id: keepId(input.extraUsername, input.extraTelegramId), is_primary: false });
  }
  if (rows.length === 2 && rows[0]?.username && rows[0].username.toLowerCase() === rows[1]?.username?.toLowerCase()) {
    throw new AppError('validation', 'Основной и дополнительный капитан совпадают', { extraUsername: 'Укажите другого человека или оставьте пустым' });
  }
  unwrap(await db.from('team_captains').delete().eq('team_id', teamId), 'teams.captains_clear');
  if (rows.length > 0) unwrap(await db.from('team_captains').insert(rows), 'teams.captains_insert');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'team.captains_updated',
    objectType: 'team',
    objectId: teamId,
    before: { captains: before.map((c) => ({ username: c.username, primary: c.is_primary })) },
    after: { captains: rows.map((c) => ({ username: c.username, primary: c.is_primary })) },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  await notifyTeamlistChanged(await groupsOfTeam(teamId));
}

export async function deleteTeam(user: SessionUser, teamId: string, meta: RequestMeta): Promise<void> {
  const info = await loadTeamAccessInfo(teamId);
  if (!canDeleteTeam(toActor(user), info)) throw new AppError('forbidden', 'Удалить карточку может владелец платформы или её автор');
  const db = getDb();
  const inSlots = unwrap(await db.from('group_slots').select('id').eq('team_id', teamId).limit(1), 'teams.delete_slots') as Array<{ id: string }>;
  if (inSlots.length > 0) throw new AppError('conflict', 'Команда стоит в слотах турниров — сначала уберите её из групп');
  const inResults = unwrap(await db.from('game_results').select('id').eq('team_id', teamId).limit(1), 'teams.delete_results') as Array<{ id: string }>;
  if (inResults.length > 0) throw new AppError('conflict', 'У команды есть результаты игр — карточку нельзя удалить, чтобы не сломать таблицы');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'team.deleted',
    objectType: 'team',
    objectId: teamId,
    before: { name: info.name, tag: info.tag },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  unwrap(await db.from('teams').delete().eq('id', teamId), 'teams.delete');
  await removePublicImage(info.logoPath);
}

export async function uploadTeamLogo(user: SessionUser, teamId: string, file: File, meta: RequestMeta): Promise<void> {
  const info = await requireTeamEditor(user, teamId);
  const image = await processUploadedImage(file, 'team_logo');
  const path = await uploadPublicImage('teams', image);
  const { error } = await getDb().from('teams').update({ logo_path: path }).eq('id', teamId);
  if (error) {
    await removePublicImage(path);
    unwrap({ data: null, error }, 'teams.logo_update');
  }
  await removePublicImage(info.logoPath);
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'team.logo_updated',
    objectType: 'team',
    objectId: teamId,
    after: { width: image.width, height: image.height },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function removeTeamLogo(user: SessionUser, teamId: string, meta: RequestMeta): Promise<void> {
  const info = await requireTeamEditor(user, teamId);
  if (!info.logoPath) return;
  unwrap(await getDb().from('teams').update({ logo_path: null }).eq('id', teamId), 'teams.logo_remove');
  await removePublicImage(info.logoPath);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'team.logo_removed', objectType: 'team', objectId: teamId, ip: meta.ip, userAgent: meta.userAgent });
}

// ---------------------------------------------------------------------
// Поиск для «Вписать» в слот
// ---------------------------------------------------------------------

export async function searchTeamsForGroup(user: SessionUser, tournamentId: string, groupId: string, query: string): Promise<TeamPickItem[]> {
  await requireTournamentAccess(user, tournamentId, 'slots.edit');
  const group = await loadGroupInTournament(tournamentId, groupId);
  const q = normalizeName(query);
  if (!q) return [];
  const db = getDb();
  const found = unwrap(await db.rpc('search_teams', { p_query: q, p_limit: 12 }), 'teams.pick_search') as Array<{
    id: string;
    name: string;
    tag: string;
    logo_path: string | null;
  }>;
  if (found.length === 0) return [];
  const taken = unwrap(
    await db
      .from('group_slots')
      .select('team_id, groups!inner(name)')
      .eq('stage_id', group.stage_id)
      .in('team_id', found.map((f) => f.id)),
    'teams.pick_taken',
  ) as unknown as Array<{ team_id: string; groups: { name: string } | null }>;
  const takenBy = new Map(taken.map((t) => [t.team_id, t.groups?.name ?? '—']));
  return found.map((f) => ({ id: f.id, name: f.name, tag: f.tag, logoUrl: publicStorageUrl(f.logo_path), inStageGroup: takenBy.get(f.id) ?? null }));
}
