import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeRating, monthLabel, mskMonthOf, mskMonthRange, previousMonth, type RatingGame } from '../../src/features/rating/rating.calculator.ts';

const rules = new Map([
  ['s1', { placementPoints: [10, 6, 5, 4], killPoints: 1 }],
  ['fin', { placementPoints: [15, 12, 10], killPoints: 1 }],
]);
const g = (stageId: string, isFinal: boolean, playedAt: string, rows: Array<[string, number | null, number, boolean?]>): RatingGame => ({
  stageId,
  isFinal,
  playedAt,
  rows: rows.map(([teamId, place, kills, absent]) => ({ teamId, place, kills, absent: absent ?? false })),
});
const games = [
  g('s1', false, '2026-10-31T20:00:00Z', [['a', 1, 5], ['b', 2, 9]]), // 31.10 23:00 МСК
  g('s1', false, '2026-10-31T21:30:00Z', [['a', 2, 3], ['b', 1, 0], ['c', null, 0, true]]), // 1.11 00:30 МСК
  g('fin', true, '2026-11-10T15:00:00Z', [['b', 1, 4], ['a', 3, 6]]),
];

test('рейтинг: очки по правилу стадии, сортировка, неявка не считается', () => {
  const all = computeRating(games, rules, { finalsOnly: false });
  assert.deepEqual(all.map((e) => [e.teamId, e.points, e.kills, e.games, e.wwcd]), [
    ['b', 15 + 10 + 19, 13, 3, 2],
    ['a', 15 + 9 + 16, 14, 3, 1],
  ]);
  assert.equal(all.find((e) => e.teamId === 'c'), undefined);
});

test('рейтинг: только финалы и месяц по Москве', () => {
  assert.deepEqual(computeRating(games, rules, { finalsOnly: true }).map((e) => e.teamId), ['b', 'a']);
  const nov = mskMonthRange('2026-11');
  const r = computeRating(games, rules, { finalsOnly: false, ...nov });
  // Игра 31.10 23:00 МСК — октябрь; 1.11 00:30 МСК — ноябрь
  assert.equal(r.find((e) => e.teamId === 'a')?.games, 2);
  assert.equal(mskMonthOf(new Date('2026-10-31T21:30:00Z')), '2026-11');
  assert.equal(previousMonth('2026-01'), '2025-12');
  assert.equal(monthLabel('2026-11'), 'ноябрь 2026');
});

test('рейтинг: равные делят место', () => {
  const r = computeRating([g('s1', false, '2026-11-02T10:00:00Z', [['x', 2, 3], ['y', 2, 3], ['z', 1, 0]])], rules, { finalsOnly: false });
  assert.deepEqual(r.map((e) => [e.teamId, e.rank]), [['z', 1], ['x', 2], ['y', 2]]);
});
