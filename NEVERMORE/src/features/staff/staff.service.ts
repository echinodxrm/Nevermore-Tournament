import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { isAssistantPermission, type AppRole, type AssistantPermission, type StaffRole } from '@/features/roles/permissions.policy';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

export type StaffMember = {
  id: string;
  userId: string;
  username: string;
  displayName: string | null;
  accountRole: AppRole;
  isActive: boolean;
  role: StaffRole;
  permissions: AssistantPermission[];
  createdAt: string;
};

type StaffRow = {
  id: string;
  user_id: string;
  role: StaffRole;
  permissions: string[];
  created_at: string;
  app_users: { username: string; display_name: string | null; role: AppRole; is_active: boolean } | null;
};

export async function listStaff(user: SessionUser, tournamentId: string): Promise<StaffMember[]> {
  await requireTournamentAccess(user, tournamentId, 'staff.manage');
  const rows = unwrap(
    await getDb()
      .from('tournament_staff')
      .select('id, user_id, role, permissions, created_at, app_users!tournament_staff_user_id_fkey(username, display_name, role, is_active)')
      .eq('tournament_id', tournamentId)
      .order('created_at'),
    'staff.list',
  ) as unknown as StaffRow[];
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    username: r.app_users?.username ?? '—',
    displayName: r.app_users?.display_name ?? null,
    accountRole: r.app_users?.role ?? 'assistant',
    isActive: r.app_users?.is_active ?? false,
    role: r.role,
    permissions: r.permissions.filter(isAssistantPermission),
    createdAt: r.created_at,
  }));
}

export async function addStaff(
  user: SessionUser,
  tournamentId: string,
  input: { username: string; role: StaffRole; permissions: AssistantPermission[] },
  meta: RequestMeta,
): Promise<void> {
  const access = await requireTournamentAccess(user, tournamentId, 'staff.manage');
  const target = unwrapMaybe(
    await getDb().from('app_users').select('id, username, role, is_active').eq('username', input.username.toLowerCase()).maybeSingle(),
    'staff.find_user',
  ) as { id: string; username: string; role: AppRole; is_active: boolean } | null;
  // Одинаковый ответ для «нет такого» и «нельзя назначить»: список аккаунтов не перебирается
  if (!target || !target.is_active || target.role === 'owner' || target.id === access.ownerId) {
    throw new AppError('validation', 'Аккаунт не найден или его нельзя назначить', { username: 'Проверьте логин: судью и помощника создаёт владелец платформы' });
  }
  const permissions = input.role === 'assistant' ? input.permissions : [];
  const { error } = await getDb()
    .from('tournament_staff')
    .insert({ tournament_id: tournamentId, user_id: target.id, role: input.role, permissions, created_by: user.id });
  if (error?.code === '23505') throw new AppError('conflict', 'Этот аккаунт уже в команде турнира');
  if (error) unwrap({ data: null, error }, 'staff.add');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'staff.added',
    objectType: 'tournament_staff',
    objectId: target.id,
    tournamentId,
    after: { username: target.username, role: input.role, permissions },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function updateStaff(
  user: SessionUser,
  tournamentId: string,
  staffId: string,
  input: { role: StaffRole; permissions: AssistantPermission[] },
  meta: RequestMeta,
): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'staff.manage');
  const before = unwrapMaybe(
    await getDb().from('tournament_staff').select('id, role, permissions').eq('id', staffId).eq('tournament_id', tournamentId).maybeSingle(),
    'staff.load',
  ) as { id: string; role: StaffRole; permissions: string[] } | null;
  if (!before) throw new AppError('not_found', 'Участник не найден');
  const permissions = input.role === 'assistant' ? input.permissions : [];
  unwrap(
    await getDb().from('tournament_staff').update({ role: input.role, permissions }).eq('id', staffId).eq('tournament_id', tournamentId),
    'staff.update',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'staff.updated',
    objectType: 'tournament_staff',
    objectId: staffId,
    tournamentId,
    before: { role: before.role, permissions: before.permissions },
    after: { role: input.role, permissions },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function removeStaff(user: SessionUser, tournamentId: string, staffId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'staff.manage');
  const removed = unwrap(
    await getDb().from('tournament_staff').delete().eq('id', staffId).eq('tournament_id', tournamentId).select('user_id, role'),
    'staff.remove',
  ) as Array<{ user_id: string; role: StaffRole }>;
  if (removed.length === 0) throw new AppError('not_found', 'Участник не найден');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'staff.removed',
    objectType: 'tournament_staff',
    objectId: removed[0]?.user_id ?? staffId,
    tournamentId,
    before: { role: removed[0]?.role },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}
