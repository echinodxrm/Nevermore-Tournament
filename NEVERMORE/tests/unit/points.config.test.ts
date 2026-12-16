import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPointsSnapshot,
  DEFAULT_POINTS_CONFIG,
  describePlacementPoints,
  describeTiebreakOrder,
  normalizeTiebreakOrder,
  parsePlacementPoints,
  parsePointsSnapshot,
  resolvePointsConfig,
  snapshotToConfig,
} from '../../src/features/results/points.config.ts';

test('разбор очков за места: запятые/пробелы, хвостовые нули, ошибки', () => {
  assert.deepEqual(parsePlacementPoints('10, 6, 5 4;3 2 1 1 1 0 0'), { ok: true, value: [10, 6, 5, 4, 3, 2, 1, 1, 1] });
  assert.deepEqual(parsePlacementPoints('0'), { ok: true, value: [0] });
  assert.equal(parsePlacementPoints('').ok, false);
  assert.equal(parsePlacementPoints('10, -1').ok, false);
  assert.equal(parsePlacementPoints('10, 2.5').ok, false);
  assert.equal(parsePlacementPoints('5000').ok, false);
  assert.equal(parsePlacementPoints(Array.from({ length: 101 }, () => '1').join(',')).ok, false);
});

test('подписи для таблицы: шкала очков и цепочка тай-брейков', () => {
  assert.equal(describePlacementPoints([10, 6, 5, 4, 3, 2, 1, 1, 1]), '1 — 10 · 2 — 6 · 3 — 5 · 4 — 4 · 5 — 3 · 6 — 2 · 7–9 — 1 · 10+ — 0');
  assert.equal(describeTiebreakOrder(DEFAULT_POINTS_CONFIG.tiebreakOrder), 'TOTAL → WWCD → очки за места → ELIMS → лучшее место в последней игре → решение судьи');
});

test('порядок тай-брейков: TOTAL первым, без повторов и мусора', () => {
  assert.deepEqual(normalizeTiebreakOrder(['total', 'kills', 'kills', 'evil', 'wwcd']), ['total', 'kills', 'wwcd']);
  assert.equal(normalizeTiebreakOrder(['wwcd', 'total']), null);
  assert.equal(normalizeTiebreakOrder([]), null);
});

test('настройки турнира: свои значения или глобальный шаблон', () => {
  const global = { placementPoints: [12, 8], killPoints: 2 };
  assert.deepEqual(resolvePointsConfig({ placementPoints: null, killPoints: null, tiebreakOrder: null }, global), {
    placementPoints: [12, 8],
    killPoints: 2,
    tiebreakOrder: DEFAULT_POINTS_CONFIG.tiebreakOrder,
  });
  const own = resolvePointsConfig({ placementPoints: [15, 12], killPoints: 1, tiebreakOrder: ['total', 'kills'] }, global);
  assert.deepEqual(own, { placementPoints: [15, 12], killPoints: 1, tiebreakOrder: ['total', 'kills'] });
  // без глобального шаблона — дефолт ТЗ
  assert.deepEqual(resolvePointsConfig({ placementPoints: null, killPoints: null, tiebreakOrder: ['broken'] }, null), DEFAULT_POINTS_CONFIG);
});

test('снимок очков: изменение шаблона после старта стадии не меняет снимок', () => {
  const live = { placementPoints: [10, 6, 5], killPoints: 1, tiebreakOrder: [...DEFAULT_POINTS_CONFIG.tiebreakOrder] };
  const snapshot = buildPointsSnapshot(live, 'Nevermore Standard', new Date('2026-11-24T14:30:00Z'));
  const stored = JSON.parse(JSON.stringify(snapshot));
  live.placementPoints[0] = 99;
  live.killPoints = 5;
  const restored = parsePointsSnapshot(stored);
  assert.ok(restored);
  assert.deepEqual(snapshotToConfig(restored).placementPoints, [10, 6, 5]);
  assert.equal(snapshotToConfig(restored).killPoints, 1);
  assert.equal(restored.templateName, 'Nevermore Standard');
});

test('повреждённый снимок не принимается', () => {
  assert.equal(parsePointsSnapshot(null), null);
  assert.equal(parsePointsSnapshot({ version: 2 }), null);
  assert.equal(parsePointsSnapshot({ version: 1, placementPoints: [-1], killPoints: 1, tiebreakOrder: ['total'], templateName: null, takenAt: '2026-01-01T00:00:00Z' }), null);
  assert.equal(parsePointsSnapshot({ version: 1, placementPoints: [10], killPoints: 1, tiebreakOrder: ['wwcd'], templateName: null, takenAt: '2026-01-01T00:00:00Z' }), null);
});
