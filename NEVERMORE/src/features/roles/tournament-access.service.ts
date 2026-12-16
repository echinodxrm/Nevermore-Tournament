import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import {
  canInTournament,
  SUBSCRIPTION_GATED,
  type Actor,
  type StaffRole,
  type TournamentAction,
  type TournamentContext,
} from '@/features/roles/permissions.policy';
import { isSubscriptionActive } from '@/features/billing/subscription.policy';
import type { SessionUser } from '@/features/auth/auth.types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TournamentAccess = {
  tournamentId: string;
  ownerId: string;
  context: TournamentContext;
};

type OwnerRow = {
  id: string;
  owner_id: string;
  app_users: { role: SessionUser['role']; is_active: boolean; subscription_expires_at: string | null } | null;
};

/**
 * SEC-4 / защита от IDOR. Любое действие с турниром проходит здесь: id из запроса сверяется
 * с owner_id и tournament_staff. Чужой или несуществующий турнир — одинаковый ответ «не найдено»,
 * чтобы нельзя было перебором узнать существование чужих турниров.
 */
export async function requireTournamentAccess(
  user: SessionUser,
  tournamentId: string,
  action: TournamentAction,
): Promise<TournamentAccess> {
  if (!UUID.test(tournamentId)) throw new AppError('not_found', 'Турнир не найден');
  const db = getDb();
  const tournament = unwrapMaybe(
    await db
      .from('tournaments')
      .select('id, owner_id, app_users!tournaments_owner_id_fkey(role, is_active, subscription_expires_at)')
      .eq('id', tournamentId)
      .maybeSingle(),
    'access.tournament',
  ) as OwnerRow | null;
  if (!tournament) throw new AppError('not_found', 'Турнир не найден');

  let staff: TournamentContext['staff'] = null;
  if (user.role !== 'owner' && tournament.owner_id !== user.id) {
    const row = unwrapMaybe(
      await db
        .from('tournament_staff')
        .select('role, permissions')
        .eq('tournament_id', tournamentId)
        .eq('user_id', user.id)
        .maybeSingle(),
      'access.staff',
    ) as { role: StaffRole; permissions: string[] } | null;
    staff = row ? { role: row.role, permissions: row.permissions } : null;
  }

  const context: TournamentContext = { ownerId: tournament.owner_id, staff };
  const actor: Actor = { id: user.id, role: user.role, isActive: user.isActive, authMethod: user.authMethod };
  if (!canInTournament(actor, 'tournament.view', context)) throw new AppError('not_found', 'Турнир не найден');
  if (!canInTournament(actor, action, context)) throw new AppError('forbidden');

  // SEC-5: подписка владельца турнира (а не исполнителя) определяет доступ к платным действиям
  if (SUBSCRIPTION_GATED.has(action) && tournament.app_users) {
    const ownerActive = isSubscriptionActive({
      role: tournament.app_users.role,
      isActive: tournament.app_users.is_active,
      subscriptionExpiresAt: tournament.app_users.subscription_expires_at,
    });
    if (!ownerActive) throw new AppError('subscription_expired');
  }
  return { tournamentId, ownerId: tournament.owner_id, context };
}

/** Список id турниров, доступных пользователю (для выборок панели). */
export async function listAccessibleTournamentIds(user: SessionUser): Promise<string[] | 'all'> {
  if (user.role === 'owner') return 'all';
  const db = getDb();
  const owned = unwrap(await db.from('tournaments').select('id').eq('owner_id', user.id), 'access.owned') as Array<{ id: string }>;
  const staffed = unwrap(
    await db.from('tournament_staff').select('tournament_id').eq('user_id', user.id),
    'access.staffed',
  ) as Array<{ tournament_id: string }>;
  return [...new Set([...owned.map((r) => r.id), ...staffed.map((r) => r.tournament_id)])];
}
