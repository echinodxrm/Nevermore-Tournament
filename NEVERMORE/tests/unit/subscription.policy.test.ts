import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getSubscriptionState, isSubscriptionActive } from '../../src/features/billing/subscription.policy.ts';

const NOW = new Date('2026-11-28T12:00:00Z');
const inDays = (d: number) => new Date(NOW.getTime() + d * 86400000).toISOString();

test('владельцу подписка не нужна', () => {
  assert.equal(getSubscriptionState({ role: 'owner', isActive: true, subscriptionExpiresAt: null }, NOW).kind, 'not_required');
});

test('организатор: активна, истекла, нет даты', () => {
  assert.equal(isSubscriptionActive({ role: 'organizer', isActive: true, subscriptionExpiresAt: inDays(10) }, NOW), true);
  assert.equal(isSubscriptionActive({ role: 'organizer', isActive: true, subscriptionExpiresAt: inDays(-1) }, NOW), false);
  assert.equal(isSubscriptionActive({ role: 'organizer', isActive: true, subscriptionExpiresAt: null }, NOW), false);
  assert.equal(isSubscriptionActive({ role: 'organizer', isActive: false, subscriptionExpiresAt: inDays(10) }, NOW), false);
});

test('уведомления за 7, 3 и 1 день', () => {
  const at = (d: number) => getSubscriptionState({ role: 'organizer', isActive: true, subscriptionExpiresAt: inDays(d) }, NOW);
  const notice = (d: number) => {
    const s = at(d);
    return s.kind === 'active' ? s.noticeDay : 'x';
  };
  assert.equal(notice(10), null);
  assert.equal(notice(7), 7);
  assert.equal(notice(5), 7);
  assert.equal(notice(3), 3);
  assert.equal(notice(1), 1);
  assert.equal(notice(0.5), 1);
});
