import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStageRecords, formatRecordValue, recordsSetByMatch, type RecordGame } from '../../src/features/records/stage-records.calculator.ts';

const rule = { placementPoints: [10, 6, 5, 4, 3, 2, 1, 1], killPoints: 1 };
const g = (id: string, at: string, rows: Array<[string, number | null, number, boolean?]>, num = 1, group = 'g1'): RecordGame => ({
  matchId: id,
  groupId: group,
  gameNumber: num,
  finalizedAt: at,
  rows: rows.map(([teamId, place, kills, absent]) => ({ teamId, place, kills, absent: absent ?? false })),
});

const games = [
  g('m1', '2026-11-01T10:00:00Z', [['a', 1, 8], ['b', 2, 12], ['c', 4, 2]], 1),
  g('m2', '2026-11-01T11:00:00Z', [['a', 2, 5], ['b', 1, 12], ['c', 3, 4]], 2),
  g('m3', '2026-11-01T12:00:00Z', [['a', 3, 15], ['b', 5, 1], ['c', 1, 0]], 3),
];

test('рекорды: строгое превышение, равенство остаётся за первым', () => {
  const r = computeStageRecords(games, rule, 3);
  assert.deepEqual([r.get('team_kills_game')?.teamId, r.get('team_kills_game')?.value, r.get('team_kills_game')?.matchId], ['a', 15, 'm3']);
  // 12 киллов у b в m1 и m2: m2 не бьёт рекорд, у b в m2 больше очков (10+12=22 > 6+12=18)
  assert.equal(r.get('team_points_game')?.value, 22);
  assert.equal(r.get('team_points_game')?.matchId, 'm2');
  // a: топ-3 в трёх играх подряд
  assert.deepEqual([r.get('top_streak')?.teamId, r.get('top_streak')?.value], ['a', 3]);
});

test('рекорды: откат (удаление игры) пересчитывает значения детерминированно', () => {
  const r = computeStageRecords(games.filter((x) => x.matchId !== 'm3'), rule, 3);
  assert.equal(r.get('team_kills_game')?.value, 12);
  assert.equal(r.get('team_kills_game')?.matchId, 'm1');
  assert.equal(r.get('top_streak')?.value, 2);
});

test('рекорды: неявка обрывает серию; первая игра стадии не «бьёт» рекорд', () => {
  const withAbsent = [...games.slice(0, 2), g('m3', '2026-11-01T12:00:00Z', [['a', null, 0, true], ['b', 1, 3], ['c', 2, 0]], 3)];
  const streak = computeStageRecords(withAbsent, rule, 3).get('top_streak');
  assert.deepEqual([streak?.teamId, streak?.value], ['b', 3]);
  assert.equal(recordsSetByMatch(games, 'm1', rule, 3).length, 0);
  const set = recordsSetByMatch(games, 'm3', rule, 3).map((x) => x.metric).sort();
  assert.deepEqual(set, ['team_kills_game', 'top_streak']);
  assert.deepEqual(recordsSetByMatch(games, 'm2', rule, 3).map((x) => x.metric), ['team_points_game']);
});

test('рекорды: подписи', () => {
  assert.equal(formatRecordValue({ metric: 'team_kills_game', value: 21 }, 3), '21 килл за игру');
  assert.equal(formatRecordValue({ metric: 'team_kills_game', value: 19 }, 3), '19 киллов за игру');
  assert.equal(formatRecordValue({ metric: 'team_points_game', value: 68.5 }, 3), '68.5 pts за игру');
  assert.equal(formatRecordValue({ metric: 'top_streak', value: 4 }, 3), '4 игры подряд в топ-3');
});
