import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { can } from '@/features/roles/permissions.policy';
import { toActor } from '@/features/auth/auth.guards';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { ownerSubscriptionActive } from '@/features/telegram/telegram-outbox.service';
import { BROADCAST_ERRORS, BROADCAST_KEYBOARD, BROADCAST_LIMITS, buildBroadcastMessage, type BroadcastAudience } from '@/features/broadcasts/broadcast.helpers';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Массовые рассылки через бота (SEC-29): капитанам турнира/стадии/группы или (владелец)
 * всем, кто нажимал /start. Лимиты, подписка и постановка в очередь — в SQL одной транзакцией.
 */

export type BroadcastTarget = { audience: BroadcastAudience; tournamentId: string | null; scopeId: string | null };

async function authorize(user: SessionUser, target: BroadcastTarget): Promise<{ title: string }> {
  if (target.audience === 'platform') {
    if (!can(toActor(user), 'broadcasts.platform')) throw new AppError('forbidden', 'Рассылку всем пользователям бота отправляет владелец площадки');
    return { title: 'Nevermore' };
  }
  if (!target.tournamentId) throw new AppError('validation', 'Не выбран турнир');
  await requireTournamentAccess(user, target.tournamentId, 'telegram.broadcast');
  if (!(await ownerSubscriptionActive(target.tournamentId))) throw new AppError('subscription_expired', 'Подписка организатора истекла — рассылки недоступны');
  if (target.audience !== 'tournament') {
    if (!target.scopeId) throw new AppError('validation', target.audience === 'stage' ? 'Выберите стадию' : 'Выберите группу');
    const table = target.audience === 'stage' ? 'stages' : 'groups';
    const ok = unwrapMaybe(await getDb().from(table).select('id').eq('id', target.scopeId).eq('tournament_id', target.tournamentId).maybeSingle(), 'broadcast.scope');
    if (!ok) throw new AppError('not_found', 'Стадия или группа не найдена');
  }
  const t = unwrap(await getDb().from('tournaments').select('title').eq('id', target.tournamentId).single(), 'broadcast.title') as { title: string };
  return { title: t.title };
}

export async function countRecipients(user: SessionUser, target: BroadcastTarget): Promise<{ count: number; limit: number }> {
  await authorize(user, target);
  const rows = unwrap(
    await getDb().rpc('broadcast_recipients', { p_audience: target.audience, p_tournament_id: target.tournamentId, p_scope_id: target.scopeId }),
    'broadcast.count',
  ) as unknown[];
  const limits = user.role === 'owner' ? BROADCAST_LIMITS.owner : BROADCAST_LIMITS.organizer;
  return { count: rows.length, limit: limits.perBroadcast };
}

export async function sendBroadcast(user: SessionUser, target: BroadcastTarget, text: string, meta: RequestMeta): Promise<number> {
  const { title } = await authorize(user, target);
  const limits = user.role === 'owner' ? BROADCAST_LIMITS.owner : BROADCAST_LIMITS.organizer;
  const res = unwrap(
    await getDb().rpc('create_broadcast', {
      p_author: user.id,
      p_audience: target.audience,
      p_tournament_id: target.tournamentId,
      p_scope_id: target.scopeId,
      p_text: buildBroadcastMessage(title, text),
      p_keyboard: BROADCAST_KEYBOARD,
      p_max_recipients: limits.perBroadcast,
      p_daily_recipients: limits.perDay,
      p_daily_broadcasts: limits.broadcastsPerDay,
    }),
    'broadcast.create',
  ) as { ok: boolean; id?: string; recipients?: number; error?: string; left?: number };
  if (!res.ok || !res.id) {
    const base = BROADCAST_ERRORS[res.error ?? ''] ?? 'Не удалось отправить рассылку';
    throw new AppError('validation', res.error === 'daily_recipients' && typeof res.left === 'number' ? `${base}: осталось ${res.left}` : base);
  }
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'broadcast.sent',
    objectType: 'broadcast',
    objectId: res.id,
    tournamentId: target.tournamentId,
    after: { audience: target.audience, scope: target.scopeId, recipients: res.recipients, length: text.length },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return res.recipients ?? 0;
}

export type BroadcastHistoryItem = { id: string; audience: BroadcastAudience; text: string; recipients: number; createdAt: string; author: string | null };

export async function listBroadcasts(user: SessionUser, tournamentId: string | null): Promise<BroadcastHistoryItem[]> {
  let q = getDb().from('broadcasts').select('id, audience, text, recipients, created_at, app_users(username)').order('created_at', { ascending: false }).limit(20);
  if (tournamentId) {
    await requireTournamentAccess(user, tournamentId, 'tournament.view');
    q = q.eq('tournament_id', tournamentId);
  } else {
    if (!can(toActor(user), 'broadcasts.platform')) throw new AppError('forbidden');
    q = q.is('tournament_id', null);
  }
  const rows = unwrap(await q, 'broadcast.list') as unknown as Array<{ id: string; audience: BroadcastAudience; text: string; recipients: number; created_at: string; app_users: { username: string } | null }>;
  return rows.map((r) => ({ id: r.id, audience: r.audience, text: r.text, recipients: r.recipients, createdAt: r.created_at, author: r.app_users?.username ?? null }));
}
