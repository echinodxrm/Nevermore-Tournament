import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeQualifications, type GroupStanding } from '../../src/features/pipeline/stage-qualification.calculator.ts';

const g = (id: string, totals: number[]): GroupStanding => ({
  groupId: id,
  rows: totals.map((t, i) => ({ teamId: `${id}${i + 1}`, rank: i + 1, total: t, wwcd: 0, placementPoints: t / 2, elimPoints: t / 2 })),
});

test('топ-N из каждой группы + резерв по ярусам мест', () => {
  const rows = computeQualifications([g('A', [50, 40, 30, 20]), g('B', [60, 35, 34, 10])], 'top_per_group', 2, 3);
  assert.deepEqual(rows.filter((r) => r.reserve_order === undefined).map((r) => r.team_id), ['A1', 'A2', 'B1', 'B2']);
  // резерв: 3-и места по очкам (B3=34 > A3=30), затем лучшее 4-е (A4=20)
  assert.deepEqual(rows.filter((r) => r.reserve_order !== undefined).map((r) => [r.team_id, r.reserve_order]), [['B3', 1], ['A3', 2], ['A4', 3]]);
});

test('топ-N общей таблицы: TOTAL, затем WWCD', () => {
  const a = g('A', [50, 40]);
  const b = g('B', [40, 10]);
  (b.rows[0] as { wwcd: number }).wwcd = 2;
  const rows = computeQualifications([a, b], 'top_overall', 2, 1);
  assert.deepEqual(rows.map((r) => [r.team_id, r.reserve_order ?? 0]), [['A1', 0], ['B1', 0], ['A2', 1]]);
});

test('команда дважды (две группы) попадает один раз; «вручную» — пусто', () => {
  const twice: GroupStanding[] = [
    { groupId: 'A', rows: [{ teamId: 'X', rank: 1, total: 10, wwcd: 0, placementPoints: 5, elimPoints: 5 }] },
    { groupId: 'B', rows: [{ teamId: 'X', rank: 1, total: 20, wwcd: 0, placementPoints: 5, elimPoints: 15 }] },
  ];
  assert.equal(computeQualifications(twice, 'top_overall', 5, 0).length, 1);
  assert.equal(computeQualifications(twice, 'top_overall', 5, 0)[0]?.source_total, 20, 'берётся лучший результат');
  assert.deepEqual(computeQualifications(twice, 'manual', 5, 5), []);
});
