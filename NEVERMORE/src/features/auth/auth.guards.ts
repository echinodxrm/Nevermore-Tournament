import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/auth.service';
import { AppError } from '@/lib/app-error.errors';
import { can, type PlatformAction } from '@/features/roles/permissions.policy';
import { isSubscriptionActive } from '@/features/billing/subscription.policy';
import type { SessionUser } from '@/features/auth/auth.types';

export function toActor(user: SessionUser) {
  return { id: user.id, role: user.role, isActive: user.isActive, authMethod: user.authMethod };
}

/** Для страниц: без входа — на /login. */
export async function requirePageUser(nextPath?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login');
  return user;
}

/** Для страниц: нет права — 404-подобный отказ без раскрытия деталей. */
export async function requirePagePermission(action: PlatformAction, nextPath?: string): Promise<SessionUser> {
  const user = await requirePageUser(nextPath);
  if (!can(toActor(user), action)) redirect('/panel?denied=1');
  return user;
}

/** Для серверных действий и API: исключения AppError, которые превращаются в понятный ответ. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AppError('unauthorized');
  return user;
}

export async function requirePermission(action: PlatformAction): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(toActor(user), action)) throw new AppError('forbidden');
  return user;
}

/** SEC-5: блокировка в сервисном слое, а не только в интерфейсе. */
export function assertSubscriptionActive(user: SessionUser): void {
  if (!isSubscriptionActive({ role: user.role, isActive: user.isActive, subscriptionExpiresAt: user.subscriptionExpiresAt })) {
    throw new AppError('subscription_expired');
  }
}

/**
 * Для страниц панели: «не найдено» и «нет прав» на объект выглядят одинаково (404),
 * чтобы перебором id нельзя было узнать о чужих турнирах, группах и командах.
 */
export async function loadOr404<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof AppError && (error.code === 'not_found' || error.code === 'forbidden')) notFound();
    throw error;
  }
}
