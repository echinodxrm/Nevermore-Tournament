import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTeamStats, type TeamGame } from '../../src/features/team-stats/team-stats.calculator.ts';

const g = (place: number | null, kills = 0, extra: Partial<TeamGame> = {}): TeamGame => ({ place, kills, absent: place === null, isFinal: false, tournamentId: 't1', ...extra });

test('статистика: WWCD, топ-3, среднее место, киллы, финалы', () => {
  const s = computeTeamStats([g(1, 10), g(3, 4), g(8, 2, { isFinal: true, tournamentId: 't2' }), g(null)], { noShows: 0, declined: 1 });
  assert.equal(s.games, 3);
  assert.equal(s.wwcd, 1);
  assert.equal(s.top3, 2);
  assert.equal(s.avgPlace, 4);
  assert.equal(s.bestPlace, 1);
  assert.equal(s.kills, 16);
  assert.equal(s.killsPerGame, 5.3);
  assert.equal(s.tournaments, 2);
  assert.equal(s.finals, 1);
});

test('надёжность: пропуски игр и неявки, отказ не штрафуется, мало данных — без оценки', () => {
  const games = Array.from({ length: 18 }, () => g(5)).concat([g(null), g(null)]);
  const s = computeTeamStats(games, { noShows: 0, declined: 3 });
  assert.equal(s.reliability.score, 90); // 18 из 20
  assert.equal(s.reliability.tone, 'ok');
  const noShow = computeTeamStats(games, { noShows: 1, declined: 0 });
  assert.equal(noShow.reliability.score, 75); // 18 / (18 + 2 + 4)
  assert.equal(noShow.reliability.tone, 'warn');
  assert.equal(computeTeamStats([g(2), g(4)], { noShows: 0, declined: 0 }).reliability.score, null);
  assert.equal(computeTeamStats([], { noShows: 0, declined: 0 }).avgPlace, null);
});
