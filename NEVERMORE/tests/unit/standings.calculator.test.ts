import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStandings, gamePoints, placementPointsFor, type GameResults } from '../../src/features/results/standings.calculator.ts';
import { DEFAULT_POINTS_CONFIG, type PointsConfig } from '../../src/features/results/points.config.ts';

const cfg = (over: Partial<PointsConfig> = {}): PointsConfig => ({ ...DEFAULT_POINTS_CONFIG, ...over });
const row = (teamId: string, place: number | null, kills: number, absent = false) => ({ teamId, place, kills, absent });

test('дефолтный пресет ТЗ: 10/6/5/4/3/2/1/1/1, 10+ = 0, килл = 1', () => {
  const p = DEFAULT_POINTS_CONFIG.placementPoints;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 18].map((pl) => placementPointsFor(pl, p)), [10, 6, 5, 4, 3, 2, 1, 1, 1, 0, 0]);
  assert.equal(placementPointsFor(null, p), 0);
  assert.equal(gamePoints(row('a', 1, 7), DEFAULT_POINTS_CONFIG), 17);
  assert.equal(gamePoints(row('a', null, 0, true), DEFAULT_POINTS_CONFIG), 0);
});

test('сумма по играм, WWCD, очки за места и киллы', () => {
  const games: GameResults[] = [
    { gameNumber: 1, rows: [row('a', 1, 5), row('b', 2, 8), row('c', 3, 0)] },
    { gameNumber: 2, rows: [row('a', 3, 2), row('b', 1, 1), row('c', 2, 4)] },
  ];
  const s = computeStandings(['a', 'b', 'c'], games, cfg());
  const byId = Object.fromEntries(s.rows.map((r) => [r.teamId, r]));
  assert.equal(byId.a?.total, 10 + 5 + 5 + 2);
  assert.equal(byId.b?.total, 6 + 8 + 10 + 1);
  assert.equal(byId.c?.total, 5 + 0 + 6 + 4);
  assert.deepEqual(s.rows.map((r) => r.teamId), ['b', 'a', 'c']);
  assert.equal(byId.b?.wwcd, 1);
  assert.equal(byId.a?.placementPoints, 15);
  assert.equal(byId.a?.elimPoints, 7);
  assert.equal(byId.a?.bestPlace, 1);
  assert.equal(s.lastGameNumber, 2);
  assert.equal(s.hasUnresolvedTies, false);
});

test('тай-брейк по умолчанию: при равном TOTAL выше команда с WWCD', () => {
  // a: 1 место 0 киллов = 10; b: 2 место 4 килла = 10
  const s = computeStandings(['b', 'a'], [{ gameNumber: 1, rows: [row('a', 1, 0), row('b', 2, 4)] }], cfg());
  assert.deepEqual(s.rows.map((r) => r.teamId), ['a', 'b']);
  assert.equal(s.rows[0]?.total, s.rows[1]?.total);
});

test('тай-брейк: очки за места, затем ELIMS, затем место в последней игре', () => {
  const config = cfg({ placementPoints: [10, 6, 5, 4], killPoints: 1 });
  // a: 6+4 = 10 (места 6, киллы 4); b: 5+5 = 10 (места 5, киллы 5); WWCD нет ни у кого
  let s = computeStandings(['b', 'a'], [{ gameNumber: 1, rows: [row('x', 1, 0), row('a', 2, 4), row('b', 3, 5)] }], config);
  assert.deepEqual(s.rows.filter((r) => r.teamId !== 'x').map((r) => r.teamId), ['a', 'b']);

  // равны TOTAL, WWCD и очки за места → решают киллы
  const games: GameResults[] = [
    { gameNumber: 1, rows: [row('a', 2, 3), row('b', 3, 1)] },
    { gameNumber: 2, rows: [row('a', 3, 0), row('b', 2, 2)] },
  ];
  // a: 6+3 + 5+0 = 14 (PP 11, kills 3); b: 5+1 + 6+2 = 14 (PP 11, kills 3) → полностью равны до места в последней игре
  s = computeStandings(['a', 'b'], games, config);
  assert.deepEqual(s.rows.map((r) => r.teamId), ['b', 'a'], 'в последней игре b — 2-я, a — 3-я');
  assert.equal(s.rows[0]?.lastGamePlace, 2);
});

test('полная ничья помечается для судьи, ручной порядок её разрешает', () => {
  const games: GameResults[] = [{ gameNumber: 1, rows: [row('a', 3, 1), row('b', 4, 2), row('w', 1, 0)] }];
  const config = cfg({ placementPoints: [10, 6, 5, 4], killPoints: 1, tiebreakOrder: ['total', 'wwcd', 'manual'] });
  let s = computeStandings(['a', 'b', 'w'], games, config);
  const a = s.rows.find((r) => r.teamId === 'a');
  const b = s.rows.find((r) => r.teamId === 'b');
  assert.equal(a?.total, 6);
  assert.equal(b?.total, 6);
  assert.equal(a?.tieUnresolved, true);
  assert.equal(b?.tieUnresolved, true);
  assert.equal(s.hasUnresolvedTies, true);
  assert.deepEqual(s.tieGroups, [['a', 'b']]);

  s = computeStandings(['a', 'b', 'w'], games, config, ['b', 'a']);
  assert.deepEqual(s.rows.map((r) => r.teamId), ['w', 'b', 'a']);
  assert.equal(s.hasUnresolvedTies, false);
});

test('свой порядок тай-брейков турнира меняет итог', () => {
  // равный TOTAL = 12: a — WWCD без киллов, b — 2 место и 6 киллов
  const games: GameResults[] = [{ gameNumber: 1, rows: [row('a', 1, 2), row('b', 2, 6)] }];
  const byWwcd = computeStandings(['a', 'b'], games, cfg());
  const byKills = computeStandings(['a', 'b'], games, cfg({ tiebreakOrder: ['total', 'kills', 'wwcd'] }));
  assert.deepEqual(byWwcd.rows.map((r) => r.teamId), ['a', 'b']);
  assert.deepEqual(byKills.rows.map((r) => r.teamId), ['b', 'a']);
});

test('«не играла»: 0 очков, игра не засчитывается, в последней игре — худшая', () => {
  const games: GameResults[] = [
    { gameNumber: 1, rows: [row('a', 1, 0), row('b', 2, 4)] },
    { gameNumber: 2, rows: [row('a', null, 0, true), row('b', 1, 0)] },
  ];
  const s = computeStandings(['a', 'b'], games, cfg());
  const a = s.rows.find((r) => r.teamId === 'a');
  assert.equal(a?.games, 1);
  assert.equal(a?.lastGamePlace, null);
  assert.equal(a?.perGame[2]?.absent, true);
  assert.equal(a?.perGame[2]?.points, 0);
});

test('команда без результатов остаётся в таблице с нулями и не считается ничьей', () => {
  const s = computeStandings(['a', 'b', 'c'], [{ gameNumber: 1, rows: [row('a', 1, 1)] }], cfg());
  assert.equal(s.rows.length, 3);
  assert.equal(s.rows[0]?.teamId, 'a');
  assert.equal(s.rows.some((r) => r.tieUnresolved), false);
});

test('дробные очки за килл округляются до сотых', () => {
  const s = computeStandings(['a'], [{ gameNumber: 1, rows: [row('a', 2, 3)] }, { gameNumber: 2, rows: [row('a', 2, 1)] }], cfg({ killPoints: 1.5 }));
  assert.equal(s.rows[0]?.elimPoints, 6);
  assert.equal(s.rows[0]?.total, 18);
  const t = computeStandings(['a'], [{ gameNumber: 1, rows: [row('a', 10, 1)] }], cfg({ killPoints: 0.33 }));
  assert.equal(t.rows[0]?.total, 0.33);
});

test('9.7: откат ревизии возвращает таблицу к прежним значениям', () => {
  const rev1: GameResults[] = [{ gameNumber: 1, rows: [row('a', 1, 5), row('b', 2, 3)] }];
  const rev2: GameResults[] = [{ gameNumber: 1, rows: [row('a', 2, 5), row('b', 1, 3)] }];
  const before = computeStandings(['a', 'b'], rev1, cfg());
  const edited = computeStandings(['a', 'b'], rev2, cfg());
  assert.notDeepEqual(edited.rows.map((r) => r.teamId), before.rows.map((r) => r.teamId));
  const rolledBack = computeStandings(['a', 'b'], rev1.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r })) })), cfg());
  assert.deepEqual(rolledBack, before);
});

test('порядок игр на входе не влияет на «последнюю игру»', () => {
  const games: GameResults[] = [
    { gameNumber: 2, rows: [row('a', 2, 0), row('b', 1, 0)] },
    { gameNumber: 1, rows: [row('a', 1, 0), row('b', 2, 0)] },
  ];
  const s = computeStandings(['a', 'b'], games, cfg({ tiebreakOrder: ['total', 'last_game_place'] }));
  assert.equal(s.lastGameNumber, 2);
  assert.deepEqual(s.rows.map((r) => r.teamId), ['b', 'a']);
});

test('соседние, но разные ничьи — отдельные группы', () => {
  // a=b (6 очков), c=d (4 очка): две независимые ничьи подряд
  const config = cfg({ placementPoints: [10, 6, 5, 4, 3], killPoints: 1, tiebreakOrder: ['total', 'manual'] });
  const games: GameResults[] = [{ gameNumber: 1, rows: [row('w', 1, 0), row('a', 3, 1), row('b', 4, 2), row('c', 5, 1), row('d', 2, -2)] }];
  const s = computeStandings(['w', 'a', 'b', 'c', 'd'], games, config);
  assert.deepEqual(s.tieGroups, [['a', 'b'], ['c', 'd']]);
});
