import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/** Панель «Здоровье системы» (5F, 6.13 ж) и аварийные выключатели очереди (SEC-28). Только владелец. */
export type QueueStats = {
  byStatus: Record<string, number>;
  pendingByKind: Record<string, number>;
  oldestPendingSeconds: number | null;
  sentLastHour: number;
  deadLastDay: number;
};

export type BotRuntime = { holder: string; heartbeatAt: string; expiresAt: string; alive: boolean; status: Record<string, unknown> } | null;

export type DeadJob = { id: number; kind: string; status: string; lastError: string | null; attempts: number; updatedAt: string; tournamentTitle: string | null };

export type QueueControl = { scope: string; paused: boolean; reason: string | null; updatedAt: string };

export async function getSystemHealth(): Promise<{ stats: QueueStats; runtime: BotRuntime; dead: DeadJob[]; controls: QueueControl[]; recentErrors: Array<{ jobId: number; event: string; detail: string | null; http: number | null; at: string }> }> {
  const db = getDb();
  const [statsRes, lockRes, deadRes, controlsRes, eventsRes] = await Promise.all([
    db.rpc('outbox_stats'),
    db.from('bot_runtime_lock').select('holder, heartbeat_at, expires_at, status').eq('name', 'tgbot').maybeSingle(),
    db
      .from('bot_outbox')
      .select('id, kind, status, last_error, attempts, updated_at, tournaments(title)')
      .in('status', ['dead', 'skipped_no_binding', 'blocked_subscription'])
      .order('updated_at', { ascending: false })
      .limit(25),
    db.from('bot_queue_controls').select('scope, paused, reason, updated_at').order('scope'),
    db.from('bot_outbox_events').select('job_id, event, detail, http_status, created_at').in('event', ['retry', 'dead', 'possible_duplicate', 'reaped', 'blocked']).order('created_at', { ascending: false }).limit(15),
  ]);
  const raw = unwrap(statsRes, 'health.stats') as { by_status: Record<string, number>; pending_by_kind: Record<string, number>; oldest_pending_seconds: number | null; sent_last_hour: number; dead_last_day: number };
  const lock = unwrapMaybe(lockRes, 'health.lock') as { holder: string; heartbeat_at: string; expires_at: string; status: Record<string, unknown> } | null;
  const dead = unwrap(deadRes, 'health.dead') as unknown as Array<{ id: number; kind: string; status: string; last_error: string | null; attempts: number; updated_at: string; tournaments: { title: string } | null }>;
  const controls = unwrap(controlsRes, 'health.controls') as Array<{ scope: string; paused: boolean; reason: string | null; updated_at: string }>;
  const events = unwrap(eventsRes, 'health.events') as Array<{ job_id: number; event: string; detail: string | null; http_status: number | null; created_at: string }>;
  return {
    stats: {
      byStatus: raw.by_status ?? {},
      pendingByKind: raw.pending_by_kind ?? {},
      oldestPendingSeconds: raw.oldest_pending_seconds,
      sentLastHour: raw.sent_last_hour,
      deadLastDay: raw.dead_last_day,
    },
    runtime: lock
      ? { holder: lock.holder, heartbeatAt: lock.heartbeat_at, expiresAt: lock.expires_at, alive: new Date(lock.expires_at).getTime() > Date.now(), status: lock.status }
      : null,
    dead: dead.map((d) => ({ id: d.id, kind: d.kind, status: d.status, lastError: d.last_error, attempts: d.attempts, updatedAt: d.updated_at, tournamentTitle: d.tournaments?.title ?? null })),
    controls: controls.map((c) => ({ scope: c.scope, paused: c.paused, reason: c.reason, updatedAt: c.updated_at })),
    recentErrors: events.map((e) => ({ jobId: e.job_id, event: e.event, detail: e.detail, http: e.http_status, at: e.created_at })),
  };
}

export async function retryDeadJob(user: SessionUser, jobId: number, meta: RequestMeta): Promise<string> {
  const status = unwrap(await getDb().rpc('requeue_dead_job', { p_job_id: jobId }), 'health.requeue') as string;
  if (status === 'not_found') throw new AppError('not_found', 'Задача не найдена');
  if (status === 'not_dead') throw new AppError('conflict', 'Задача уже не в dead-letter');
  if (status === 'superseded') throw new AppError('conflict', 'Уже есть более новая задача с тем же ключом — она и будет отправлена');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'outbox.job_retried', objectType: 'bot_outbox', objectId: String(jobId), ip: meta.ip, userAgent: meta.userAgent });
  return status;
}

/** Пауза: 'global', 'tournament:<uuid>' или 'kind:<тип>'. Задачи остаются pending и уйдут после снятия паузы. */
export async function setQueueControl(user: SessionUser, scope: string, paused: boolean, reason: string | null, meta: RequestMeta): Promise<void> {
  if (paused) {
    unwrap(
      await getDb().from('bot_queue_controls').upsert({ scope, paused: true, reason, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: 'scope' }),
      'health.pause',
    );
  } else {
    unwrap(await getDb().from('bot_queue_controls').delete().eq('scope', scope), 'health.resume');
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: paused ? 'outbox.paused' : 'outbox.resumed',
    objectType: 'bot_queue_controls',
    objectId: scope,
    tournamentId: scope.startsWith('tournament:') ? scope.slice('tournament:'.length) : null,
    after: { reason },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export type BackupRun = { startedAt: string; ok: boolean | null; bytes: number | null; tables: number | null; rows: number | null; error: string | null };

/** Последние ежедневные бэкапы (делает бот). */
export async function listBackupRuns(limit = 5): Promise<BackupRun[]> {
  const rows = unwrap(await getDb().from('backup_runs').select('started_at, ok, bytes, tables, rows, error').order('started_at', { ascending: false }).limit(limit), 'health.backups') as Array<{
    started_at: string; ok: boolean | null; bytes: number | null; tables: number | null; rows: number | null; error: string | null;
  }>;
  return rows.map((r) => ({ startedAt: r.started_at, ok: r.ok, bytes: r.bytes === null ? null : Number(r.bytes), tables: r.tables, rows: r.rows === null ? null : Number(r.rows), error: r.error }));
}
