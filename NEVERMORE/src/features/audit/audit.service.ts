import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { logger, redact } from '@/lib/app-logger.logger';

/** SEC-17. Журнал действий. Секреты вырезаются из before/after тем же фильтром, что и в логах. */
export type AuditEntry = {
  actorUserId: string | null;
  actorRole: string | null;
  actorTelegramId?: number | null;
  action: string;
  objectType: string;
  objectId?: string | null;
  tournamentId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
};

export async function writeAudit(entry: AuditEntry): Promise<void> {
  const { error } = await getDb()
    .from('audit_log')
    .insert({
      actor_user_id: entry.actorUserId,
      actor_role: entry.actorRole,
      actor_telegram_id: entry.actorTelegramId ?? null,
      action: entry.action,
      object_type: entry.objectType,
      object_id: entry.objectId ?? null,
      tournament_id: entry.tournamentId ?? null,
      before_data: entry.before ? redact(entry.before) : null,
      after_data: entry.after ? redact(entry.after) : null,
      ip: entry.ip ?? null,
      user_agent: entry.userAgent ?? null,
    });
  // Сбой аудита не должен ломать действие пользователя, но обязан быть виден в логах
  if (error) logger.error('audit.write_failed', { action: entry.action, code: error.code, message: error.message });
}

export type AuditRow = {
  id: number;
  actor_user_id: string | null;
  actor_role: string | null;
  action: string;
  object_type: string;
  object_id: string | null;
  tournament_id: string | null;
  ip: string | null;
  created_at: string;
  app_users: { username: string } | null;
};

export async function listAudit(params: { tournamentIds?: string[]; limit: number; beforeId?: number }): Promise<AuditRow[]> {
  let query = getDb()
    .from('audit_log')
    .select('id, actor_user_id, actor_role, action, object_type, object_id, tournament_id, ip, created_at, app_users(username)')
    .order('id', { ascending: false })
    .limit(params.limit);
  if (params.tournamentIds) query = query.in('tournament_id', params.tournamentIds);
  if (params.beforeId) query = query.lt('id', params.beforeId);
  return unwrap(await query, 'audit.list') as unknown as AuditRow[];
}
