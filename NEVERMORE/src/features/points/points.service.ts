import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import {
  DEFAULT_KILL_POINTS,
  DEFAULT_PLACEMENT_POINTS,
  resolvePointsConfig,
  type PointsConfig,
  type TiebreakCriterion,
} from '@/features/results/points.config';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

export type PointsTemplate = {
  id: string;
  ownerId: string | null;
  name: string;
  isGlobal: boolean;
  placementPoints: number[];
  killPoints: number;
};

type TemplateRow = {
  id: string;
  owner_id: string | null;
  name: string;
  is_global_default: boolean;
  placement_points: number[];
  kill_points: number | string;
};

const TEMPLATE_COLUMNS = 'id, owner_id, name, is_global_default, placement_points, kill_points';

function toTemplate(r: TemplateRow): PointsTemplate {
  return {
    id: r.id,
    ownerId: r.owner_id,
    name: r.name,
    isGlobal: r.is_global_default,
    placementPoints: r.placement_points,
    killPoints: Number(r.kill_points),
  };
}

export async function getGlobalTemplate(): Promise<PointsTemplate | null> {
  const row = unwrapMaybe(
    await getDb().from('points_templates').select(TEMPLATE_COLUMNS).eq('is_global_default', true).maybeSingle(),
    'points.global',
  ) as TemplateRow | null;
  return row ? toTemplate(row) : null;
}

/** Шаблоны, которые пользователь может выбрать: глобальный + свои. */
export async function listTemplatesFor(user: SessionUser): Promise<PointsTemplate[]> {
  const rows = unwrap(
    await getDb()
      .from('points_templates')
      .select(TEMPLATE_COLUMNS)
      .or(`is_global_default.eq.true,owner_id.eq.${user.id}`)
      .order('is_global_default', { ascending: false })
      .order('name')
      .limit(100),
    'points.templates',
  ) as TemplateRow[];
  return rows.map(toTemplate);
}

async function loadTemplate(id: string): Promise<PointsTemplate> {
  const row = unwrapMaybe(await getDb().from('points_templates').select(TEMPLATE_COLUMNS).eq('id', id).maybeSingle(), 'points.template') as TemplateRow | null;
  if (!row) throw new AppError('not_found', 'Шаблон не найден');
  return toTemplate(row);
}

function assertCanManageTemplate(user: SessionUser, template: PointsTemplate): void {
  const actor = toActor(user);
  if (template.isGlobal) {
    if (!can(actor, 'points_template.global.manage')) throw new AppError('forbidden', 'Глобальный шаблон меняет только владелец платформы (вход по паролю)');
    return;
  }
  if (template.ownerId !== user.id) throw new AppError('not_found', 'Шаблон не найден');
}

export type TemplateFields = { name: string; placementPoints: number[]; killPoints: number };

export async function createTemplate(user: SessionUser, fields: TemplateFields, meta: RequestMeta): Promise<string> {
  if (!can(toActor(user), 'tournament.create')) throw new AppError('forbidden');
  const created = unwrap(
    await getDb()
      .from('points_templates')
      .insert({ owner_id: user.id, name: fields.name, is_global_default: false, placement_points: fields.placementPoints, kill_points: fields.killPoints })
      .select('id')
      .single(),
    'points.create',
  ) as { id: string };
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'points_template.created',
    objectType: 'points_template',
    objectId: created.id,
    after: { ...fields },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return created.id;
}

export async function updateTemplate(user: SessionUser, id: string, fields: TemplateFields, meta: RequestMeta): Promise<void> {
  const before = await loadTemplate(id);
  assertCanManageTemplate(user, before);
  unwrap(
    await getDb().from('points_templates').update({ name: fields.name, placement_points: fields.placementPoints, kill_points: fields.killPoints }).eq('id', id),
    'points.update',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: before.isGlobal ? 'points_template.global_updated' : 'points_template.updated',
    objectType: 'points_template',
    objectId: id,
    before: { name: before.name, placement_points: before.placementPoints, kill_points: before.killPoints },
    after: { name: fields.name, placement_points: fields.placementPoints, kill_points: fields.killPoints },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function deleteTemplate(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  const before = await loadTemplate(id);
  if (before.isGlobal) throw new AppError('forbidden', 'Глобальный шаблон удалить нельзя — его можно только изменить');
  assertCanManageTemplate(user, before);
  // Турниры, выбравшие шаблон, сохраняют скопированные значения (points_template_id → NULL)
  unwrap(await getDb().from('points_templates').delete().eq('id', id), 'points.delete');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'points_template.deleted',
    objectType: 'points_template',
    objectId: id,
    before: { name: before.name },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

// ---------------------------------------------------------------------
// Очки и тай-брейки турнира
// ---------------------------------------------------------------------

type TournamentPointsRow = {
  id: string;
  placement_points: number[] | null;
  kill_points: number | string | null;
  tiebreak_order: string[] | null;
  max_team_kills: number;
  points_template_id: string | null;
  points_templates: { name: string } | null;
};

export type TournamentPoints = {
  config: PointsConfig;
  maxTeamKills: number;
  /** Свои значения турнира или «как в глобальном шаблоне». */
  usesGlobalDefault: boolean;
  templateId: string | null;
  /** Подпись источника: имя шаблона или «Свои настройки». */
  sourceLabel: string;
};

/** Без проверки прав: вызывается из сервисов, которые уже проверили доступ к турниру. */
export async function loadTournamentPoints(tournamentId: string): Promise<TournamentPoints> {
  const row = unwrapMaybe(
    await getDb()
      .from('tournaments')
      .select('id, placement_points, kill_points, tiebreak_order, max_team_kills, points_template_id, points_templates(name)')
      .eq('id', tournamentId)
      .maybeSingle(),
    'points.tournament',
  ) as unknown as TournamentPointsRow | null;
  if (!row) throw new AppError('not_found', 'Турнир не найден');
  const usesGlobalDefault = !row.placement_points || row.placement_points.length === 0;
  const global = usesGlobalDefault ? await getGlobalTemplate() : null;
  const config = resolvePointsConfig(
    { placementPoints: row.placement_points, killPoints: row.kill_points === null ? null : Number(row.kill_points), tiebreakOrder: row.tiebreak_order },
    global ?? { placementPoints: [...DEFAULT_PLACEMENT_POINTS], killPoints: DEFAULT_KILL_POINTS },
  );
  const sourceLabel = usesGlobalDefault
    ? `Глобальный шаблон${global ? ` «${global.name}»` : ''}`
    : row.points_templates?.name
      ? `Шаблон «${row.points_templates.name}»`
      : 'Свои настройки турнира';
  return { config, maxTeamKills: row.max_team_kills, usesGlobalDefault, templateId: row.points_template_id, sourceLabel };
}

export async function getTournamentPoints(user: SessionUser, tournamentId: string): Promise<TournamentPoints> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  return loadTournamentPoints(tournamentId);
}

export type TournamentPointsFields = {
  placementPoints: number[];
  killPoints: number;
  tiebreakOrder: TiebreakCriterion[];
  maxTeamKills: number;
};

export async function updateTournamentPoints(user: SessionUser, tournamentId: string, fields: TournamentPointsFields, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'tournament.edit');
  const before = await loadTournamentPoints(tournamentId);
  unwrap(
    await getDb()
      .from('tournaments')
      .update({
        placement_points: fields.placementPoints,
        kill_points: fields.killPoints,
        tiebreak_order: fields.tiebreakOrder,
        max_team_kills: fields.maxTeamKills,
        points_template_id: null,
      })
      .eq('id', tournamentId),
    'points.tournament_update',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'tournament.points_updated',
    objectType: 'tournament',
    objectId: tournamentId,
    tournamentId,
    before: { ...before.config, max_team_kills: before.maxTeamKills },
    after: { ...fields },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

/** Выбрать шаблон: значения копируются в турнир (позже шаблон можно менять, турнир не пострадает). */
export async function applyTemplateToTournament(user: SessionUser, tournamentId: string, templateId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'tournament.edit');
  const template = await loadTemplate(templateId);
  if (!template.isGlobal && template.ownerId !== user.id) throw new AppError('not_found', 'Шаблон не найден');
  unwrap(
    await getDb()
      .from('tournaments')
      .update({ placement_points: template.placementPoints, kill_points: template.killPoints, points_template_id: template.id })
      .eq('id', tournamentId),
    'points.apply_template',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'tournament.points_template_applied',
    objectType: 'tournament',
    objectId: tournamentId,
    tournamentId,
    after: { template_id: template.id, name: template.name, placement_points: template.placementPoints, kill_points: template.killPoints },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}
