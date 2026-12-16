import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecastStage } from '../../src/features/results/stage-forecast.calculator.ts';

test('прогноз: без сыгранных игр не строится', () => {
  assert.equal(forecastStage([{ teamId: 'a', total: 0 }], 0, 6), null);
  assert.equal(forecastStage([], 2, 6), null);
});

test('прогноз: доигранная стадия совпадает с текущими очками', () => {
  const f = forecastStage([{ teamId: 'a', total: 40 }, { teamId: 'b', total: 30 }], 6, 6);
  assert.ok(f);
  assert.equal(f.final, true);
  assert.deepEqual(f.rows.map((r) => r.projected), [40, 30]);
});

test('прогноз: темп сглаживается к среднему группы', () => {
  // 1 игра из 3: a=20, b=0; среднее группы 10 за игру; темп a=(20+10)/2=15, b=(0+10)/2=5
  const f = forecastStage([{ teamId: 'a', total: 20 }, { teamId: 'b', total: 0 }], 1, 3);
  assert.ok(f);
  assert.equal(f.remaining, 2);
  assert.deepEqual(f.rows.map((r) => r.projected), [50, 10]);
});

test('прогноз: порядок совпадает с текущим, сохраняется для равных очков', () => {
  const f = forecastStage(
    [
      { teamId: 'a', total: 30 },
      { teamId: 'b', total: 30 },
      { teamId: 'c', total: 10 },
    ],
    2,
    4,
  );
  assert.ok(f);
  assert.deepEqual(f.rows.map((r) => r.teamId), ['a', 'b', 'c']);
  // среднее группы 70/3/2≈11.67; темп a=(30+11.67)/3≈13.89 → 30+27.8=57.8
  assert.equal(f.rows[0]?.projected, 57.8);
  assert.equal(f.rows[0]?.projected, f.rows[1]?.projected);
});

test('прогноз: gamesTotal меньше сыгранных не даёт отрицательного остатка', () => {
  const f = forecastStage([{ teamId: 'a', total: 12 }], 4, 3);
  assert.ok(f);
  assert.equal(f.remaining, 0);
  assert.equal(f.rows[0]?.projected, 12);
});
