import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bannerGrid, fitText, GRID_AREA } from '../../src/features/banners/group-banner.layout.ts';

test('баннер: сетка под число команд, всё внутри области', () => {
  const g18 = bannerGrid(18);
  assert.equal(g18.cells.length, 18);
  assert.equal(g18.columns * g18.rows >= 18, true);
  for (const n of [1, 6, 12, 16, 18, 19, 25, 32]) {
    const g = bannerGrid(n);
    assert.equal(g.cells.length, n);
    for (const c of g.cells) {
      assert.ok(c.x >= GRID_AREA.x - 1 && c.x + c.w <= GRID_AREA.x + GRID_AREA.w + 1, `n=${n} x`);
      assert.ok(c.y >= GRID_AREA.y - 1 && c.y + c.h <= GRID_AREA.y + GRID_AREA.h + 1, `n=${n} y`);
      assert.ok(c.w >= 300);
    }
  }
  // Первая колонка заполняется сверху вниз
  assert.equal(g18.cells[0]?.x, g18.cells[1]?.x);
});

test('баннер: обрезка подписи', () => {
  const measure = (s: string) => s.length * 10;
  assert.equal(fitText('Short', 100, measure), 'Short');
  assert.equal(fitText('Very long team name', 100, measure), 'Very long…');
  assert.equal(fitText('Abc', 5, measure), '…');
});
