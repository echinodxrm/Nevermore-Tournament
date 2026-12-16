/**
 * SEC-5. Подписка проверяется на сервере. Владелец платформы подписки не требует.
 * Уведомления об окончании: за 7, 3 и 1 день.
 */
export const SUBSCRIPTION_NOTICE_DAYS = [7, 3, 1] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export type SubscriptionSubject = {
  role: 'owner' | 'organizer' | 'judge' | 'manager' | 'assistant';
  isActive: boolean;
  subscriptionExpiresAt: string | null;
};

export type SubscriptionState =
  | { kind: 'not_required' }
  | { kind: 'active'; expiresAt: string; daysLeft: number; noticeDay: number | null }
  | { kind: 'expired'; expiresAt: string | null };

export function getSubscriptionState(subject: SubscriptionSubject, now: Date = new Date()): SubscriptionState {
  // Владельцу подписка не нужна; судья и помощник работают в турнирах организатора,
  // поэтому для них блокировки определяются подпиской владельца турнира.
  if (subject.role !== 'organizer') return subject.isActive ? { kind: 'not_required' } : { kind: 'expired', expiresAt: null };
  if (!subject.isActive || !subject.subscriptionExpiresAt) return { kind: 'expired', expiresAt: subject.subscriptionExpiresAt };
  const expires = new Date(subject.subscriptionExpiresAt);
  if (Number.isNaN(expires.getTime()) || expires.getTime() <= now.getTime()) {
    return { kind: 'expired', expiresAt: subject.subscriptionExpiresAt };
  }
  const daysLeft = Math.ceil((expires.getTime() - now.getTime()) / DAY_MS);
  const noticeDay = [...SUBSCRIPTION_NOTICE_DAYS].sort((a, b) => a - b).find((d) => daysLeft <= d) ?? null;
  return { kind: 'active', expiresAt: subject.subscriptionExpiresAt, daysLeft, noticeDay };
}

export function isSubscriptionActive(subject: SubscriptionSubject, now: Date = new Date()): boolean {
  const state = getSubscriptionState(subject, now);
  return state.kind !== 'expired';
}

export function describeSubscription(state: SubscriptionState): string {
  switch (state.kind) {
    case 'not_required':
      return 'Подписка не требуется';
    case 'expired':
      return 'Подписка истекла';
    case 'active':
      return state.daysLeft === 1 ? 'Остался 1 день подписки' : `Осталось дней подписки: ${state.daysLeft}`;
  }
}
