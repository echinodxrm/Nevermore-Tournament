import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { BUILT_IN_PAIRS, BUILT_IN_SCHEDULES, compatible, type ScheduleTemplate } from '@/features/stages/schedule-templates';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

type Row = { id: string; owner_id: string; name: string; start_time: string; games_count: number; game_minutes: number; break_minutes: number };
const COLUMNS = 'id, owner_id, name, start_time, games_count, game_minutes, break_minutes';
const LIMIT_PER_OWNER = 30;

function toTemplate(r: Row): ScheduleTemplate & { ownerId: string } {
  return {
    id: r.id,
    ownerId: r.owner_id,
    name: r.name,
    startTime: r.start_time,
    gamesCount: r.games_count,
    gameMinutes: r.game_minutes,
    breakMinutes: r.break_minutes,
    builtIn: false,
  };
}

/** Свои шаблоны пользователя (страница «Шаблоны времени»). */
export async function listOwnScheduleTemplates(user: SessionUser): Promise<Array<ScheduleTemplate & { ownerId: string }>> {
  const rows = unwrap(
    await getDb().from('schedule_templates').select(COLUMNS).eq('owner_id', user.id).order('start_time').order('name'),
    'schedule.list_own',
  ) as Row[];
  return rows.map(toTemplate);
}

/**
 * Шаблоны, доступные при создании групп турнира: встроенные, свои и шаблоны владельца турнира
 * (судья или помощник видят расписание организатора).
 */
export async function scheduleTemplatesForTournament(user: SessionUser, tournamentOwnerId: string): Promise<ScheduleTemplate[]> {
  const owners = [...new Set([user.id, tournamentOwnerId])];
  const rows = unwrap(
    await getDb().from('schedule_templates').select(COLUMNS).in('owner_id', owners).order('start_time').order('name').limit(LIMIT_PER_OWNER * 2),
    'schedule.list_tournament',
  ) as Row[];
  return [...BUILT_IN_SCHEDULES, ...rows.map(toTemplate)];
}

/** Набор шаблонов по значению поля «Расписание»: `tpl:<id>` или `pair:<id>`. Чужие id — «не найдено». */
export function resolveScheduleChoice(choice: string, available: readonly ScheduleTemplate[]): ScheduleTemplate[] {
  const byId = new Map(available.map((t) => [t.id, t]));
  let picked: ScheduleTemplate[] = [];
  if (choice.startsWith('tpl:')) {
    const t = byId.get(choice.slice(4));
    if (t) picked = [t];
  } else if (choice.startsWith('pair:')) {
    const pair = BUILT_IN_PAIRS.find((p) => p.id === choice.slice(5));
    if (pair) picked = pair.templates.map((id) => byId.get(id)).filter((t): t is ScheduleTemplate => !!t);
  }
  if (picked.length === 0) throw new AppError('not_found', 'Шаблон времени не найден');
  if (!compatible(picked)) throw new AppError('validation', 'В наборе шаблоны с разным числом игр — выберите один шаблон');
  return picked;
}

export type ScheduleTemplateFields = { name: string; startTime: string; gamesCount: number; gameMinutes: number; breakMinutes: number };

async function loadOwn(user: SessionUser, id: string): Promise<ScheduleTemplate & { ownerId: string }> {
  const row = unwrapMaybe(await getDb().from('schedule_templates').select(COLUMNS).eq('id', id).maybeSingle(), 'schedule.load') as Row | null;
  // Чужой шаблон — тот же ответ, что и несуществующий (IDOR)
  if (!row || (row.owner_id !== user.id && user.role !== 'owner')) throw new AppError('not_found', 'Шаблон времени не найден');
  return toTemplate(row);
}

function assertCanCreate(user: SessionUser): void {
  if (!can(toActor(user), 'tournament.create')) throw new AppError('forbidden');
}

function toRow(fields: ScheduleTemplateFields) {
  return {
    name: fields.name,
    start_time: fields.startTime,
    games_count: fields.gamesCount,
    game_minutes: fields.gameMinutes,
    break_minutes: fields.breakMinutes,
  };
}

export async function createScheduleTemplate(user: SessionUser, fields: ScheduleTemplateFields, meta: RequestMeta): Promise<string> {
  assertCanCreate(user);
  const { count } = await getDb().from('schedule_templates').select('id', { count: 'exact', head: true }).eq('owner_id', user.id);
  if ((count ?? 0) >= LIMIT_PER_OWNER) throw new AppError('conflict', `Не больше ${LIMIT_PER_OWNER} своих шаблонов — удалите ненужные`);
  if (BUILT_IN_SCHEDULES.some((t) => t.name.toLowerCase() === fields.name.toLowerCase())) {
    throw new AppError('validation', 'Такое название уже у встроенного шаблона', { name: 'Название занято встроенным шаблоном' });
  }
  const created = unwrap(
    await getDb().from('schedule_templates').insert({ owner_id: user.id, ...toRow(fields) }).select('id').single(),
    'schedule.create',
  ) as { id: string };
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'schedule_template.created',
    objectType: 'schedule_template',
    objectId: created.id,
    after: { ...fields },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return created.id;
}

export async function updateScheduleTemplate(user: SessionUser, id: string, fields: ScheduleTemplateFields, meta: RequestMeta): Promise<void> {
  const before = await loadOwn(user, id);
  unwrap(await getDb().from('schedule_templates').update(toRow(fields)).eq('id', id), 'schedule.update');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'schedule_template.updated',
    objectType: 'schedule_template',
    objectId: id,
    before: { name: before.name, start_time: before.startTime, games_count: before.gamesCount },
    after: { ...fields },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function deleteScheduleTemplate(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  const before = await loadOwn(user, id);
  unwrap(await getDb().from('schedule_templates').delete().eq('id', id), 'schedule.delete');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'schedule_template.deleted',
    objectType: 'schedule_template',
    objectId: id,
    before: { name: before.name },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}
