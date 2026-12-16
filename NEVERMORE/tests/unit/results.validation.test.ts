import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateGameRows } from '../../src/features/results/results.validation.ts';

const opts = { requiredTeamIds: ['a', 'b', 'c'], maxTeamKills: 40 };

test('корректная игра: строки и «не играла»', () => {
  const r = validateGameRows(
    [
      { teamId: 'a', place: '2', kills: '5', absent: false },
      { teamId: 'b', place: 1, kills: 0, absent: false },
      { teamId: 'c', place: '9', kills: '3', absent: true },
    ],
    opts,
  );
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.deepEqual(r.rows, [
      { teamId: 'a', place: 2, kills: 5, absent: false },
      { teamId: 'b', place: 1, kills: 0, absent: false },
      { teamId: 'c', place: null, kills: 0, absent: true },
    ]);
  }
});

test('одинаковые места подсвечиваются у обеих команд', () => {
  const r = validateGameRows(
    [
      { teamId: 'a', place: '1', kills: '0', absent: false },
      { teamId: 'b', place: '1', kills: '0', absent: false },
      { teamId: 'c', place: '3', kills: '0', absent: false },
    ],
    opts,
  );
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.rowErrors.a?.place ?? '', /занято дважды/);
    assert.match(r.rowErrors.b?.place ?? '', /занято дважды/);
    assert.equal(r.rowErrors.c, undefined);
  }
});

test('место вне 1..N сыгравших, пустые и нецелые значения', () => {
  const r = validateGameRows(
    [
      { teamId: 'a', place: '3', kills: '', absent: false },
      { teamId: 'b', place: '', kills: '2.5', absent: false },
      { teamId: 'c', place: '1', kills: '0', absent: true },
    ],
    opts,
  );
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.rowErrors.a?.place ?? '', /от 1 до 2/);
    assert.match(r.rowErrors.a?.kills ?? '', /Укажите киллы/);
    assert.match(r.rowErrors.b?.place ?? '', /Укажите место/);
    assert.match(r.rowErrors.b?.kills ?? '', /Целое/);
  }
});

test('киллы: отрицательные и сверх максимума турнира', () => {
  const r = validateGameRows(
    [
      { teamId: 'a', place: '1', kills: '-1', absent: false },
      { teamId: 'b', place: '2', kills: '41', absent: false },
      { teamId: 'c', place: '3', kills: '40', absent: false },
    ],
    opts,
  );
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.ok(r.rowErrors.a?.kills);
    assert.match(r.rowErrors.b?.kills ?? '', /Не больше 40/);
    assert.equal(r.rowErrors.c, undefined);
  }
});

test('число команд совпадает с группой; дубли и пустая игра', () => {
  const missing = validateGameRows([{ teamId: 'a', place: '1', kills: '0', absent: false }], opts);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.formError ?? '', /Нет строк для 2/);

  const dup = validateGameRows(
    [
      { teamId: 'a', place: '1', kills: '0', absent: false },
      { teamId: 'a', place: '2', kills: '0', absent: false },
      { teamId: 'b', place: '3', kills: '0', absent: false },
      { teamId: 'c', place: '4', kills: '0', absent: false },
    ],
    opts,
  );
  assert.equal(dup.ok, false);

  const empty = validateGameRows(
    ['a', 'b', 'c'].map((teamId) => ({ teamId, place: null, kills: null, absent: true })),
    opts,
  );
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.formError ?? '', /хотя бы одну/);
});

test('прежний участник игры (после замены) допускается сверх обязательных', () => {
  const r = validateGameRows(
    [
      { teamId: 'a', place: '1', kills: '0', absent: false },
      { teamId: 'b', place: '2', kills: '0', absent: false },
      { teamId: 'c', place: '3', kills: '0', absent: false },
      { teamId: 'old', place: '4', kills: '1', absent: false },
    ],
    opts,
  );
  assert.equal(r.ok, true);
});
