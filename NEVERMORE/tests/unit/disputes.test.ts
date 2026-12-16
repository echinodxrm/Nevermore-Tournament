import { test } from 'node:test';
import assert from 'node:assert/strict';
import { disputeWindowEndsAt, minutesLeft, waitingLabel } from '../../src/features/disputes/disputes.helpers.ts';

test('жалобы: окно подачи и таймер очереди', () => {
  const ends = disputeWindowEndsAt('2026-11-29T15:00:00Z');
  assert.equal(ends, '2026-11-29T15:30:00.000Z');
  assert.equal(minutesLeft(ends, new Date('2026-11-29T15:10:30Z')), 20);
  assert.equal(minutesLeft(ends, new Date('2026-11-29T16:00:00Z')), 0);
  assert.deepEqual(waitingLabel('2026-11-29T15:00:00Z', new Date('2026-11-29T15:07:00Z')), { text: 'ждёт 7 мин', overdue: false });
  assert.deepEqual(waitingLabel('2026-11-29T15:00:00Z', new Date('2026-11-29T16:20:00Z')), { text: 'ждёт 1 ч 20 мин', overdue: true });
});
