import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_SCHEDULES,
  addDays,
  bulkPlan,
  compatible,
  gameRange,
  mskStartIso,
  templateGames,
  templateSummary,
} from '../../src/features/stages/schedule-templates.ts';

const byId = (id: string) => BUILT_IN_SCHEDULES.find((t) => t.id === id)!;

test('встроенные шаблоны совпадают с расписанием владельца', () => {
  assert.deepEqual(templateGames(byId('qual-evening')), [
    { start: '18:00', end: '18:30' },
    { start: '18:40', end: '19:10' },
    { start: '19:20', end: '19:50' },
    { start: '20:00', end: '20:30' },
  ]);
  assert.deepEqual(templateGames(byId('qual-night')).map((g) => g.start), ['21:00', '21:40', '22:20', '23:00']);
  assert.deepEqual(templateGames(byId('final-evening')).map((g) => `${g.start}-${g.end}`), ['17:00-17:30', '17:40-18:10', '18:20-18:50', '19:00-19:30', '19:40-20:10']);
  // Ночной финал переходит через полночь
  assert.deepEqual(templateGames(byId('final-night')).at(-1), { start: '23:40', end: '00:10' });
  assert.equal(templateSummary(byId('qual-evening')), '18:00–20:30 · 4 игры по 30 мин, перерыв 10');
  assert.equal(templateSummary(byId('final-night')), '21:00–00:10 · 5 игр по 30 мин, перерыв 10');
});

test('дата и время МСК → UTC, неверные даты отклоняются', () => {
  assert.equal(mskStartIso('2026-12-05', '18:00'), '2026-12-05T15:00:00.000Z');
  assert.equal(mskStartIso('2026-12-05', '01:30'), '2026-12-04T22:30:00.000Z');
  assert.equal(mskStartIso('2026-02-31', '18:00'), null);
  assert.equal(mskStartIso('2026-12-05', '24:00'), null);
  assert.equal(mskStartIso('05.12.2026', '18:00'), null);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('пакет: вечер и ночь по очереди, затем следующий день; параллельные лобби', () => {
  const pair = [byId('qual-evening'), byId('qual-night')];
  const plan = bulkPlan(5, '2026-12-05', pair, 1)!;
  assert.deepEqual(
    plan.map((p) => p.startsAt),
    ['2026-12-05T15:00:00.000Z', '2026-12-05T18:00:00.000Z', '2026-12-06T15:00:00.000Z', '2026-12-06T18:00:00.000Z', '2026-12-07T15:00:00.000Z'],
  );
  const parallel = bulkPlan(4, '2026-12-05', pair, 2)!;
  assert.deepEqual(parallel.map((p) => p.template.id), ['qual-evening', 'qual-evening', 'qual-night', 'qual-night']);
  assert.equal(bulkPlan(2, 'bad', pair, 1), null);
  assert.equal(compatible(pair), true);
  assert.equal(compatible([byId('qual-evening'), byId('final-evening')]), false);
});

test('диапазон игры для расписания', () => {
  assert.equal(gameRange('2026-12-05T15:00:00.000Z', 30), '18:00–18:30');
  assert.equal(gameRange('2026-12-05T15:00:00.000Z', null), '18:00');
  assert.equal(gameRange(null, 30), null);
});
