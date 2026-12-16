import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffRows, formatPoints, parseOverlayOptions, type OverlayRow } from '../../src/features/overlay/overlay-view.helpers.ts';
import { TtlCache } from '../../src/lib/ttl-cache.ts';

const row = (teamId: string, rank: number, total: number): OverlayRow => ({ teamId, rank, name: teamId, tag: teamId, logoUrl: null, total, kills: 0, wwcd: 0, games: 1 });

test('оверлей: параметры ссылки с ограничениями', () => {
  assert.deepEqual(parseOverlayOptions({}), { view: 'table', rows: 16, showLogos: true, title: true });
  assert.deepEqual(parseOverlayOptions({ view: 'top', rows: '50', logos: '0' }), { view: 'top', rows: 10, showLogos: false, title: true });
  assert.equal(parseOverlayOptions({ view: 'ticker' }).rows, 25);
  assert.equal(parseOverlayOptions({ view: 'evil', rows: '-3' }).view, 'table');
  assert.equal(parseOverlayOptions({ rows: ['8', '20'], title: '0' }).rows, 8);
  assert.equal(parseOverlayOptions({ title: '0' }).title, false);
});

test('оверлей: смена мест и очков между опросами', () => {
  assert.equal(diffRows(null, [row('a', 1, 10)]).size, 0);
  const d = diffRows([row('a', 1, 10), row('b', 2, 8), row('c', 3, 5)], [row('b', 1, 14), row('a', 2, 10), row('c', 3, 5), row('n', 4, 0)]);
  assert.deepEqual(d.get('b'), { delta: 1, totalChanged: true });
  assert.deepEqual(d.get('a'), { delta: -1, totalChanged: false });
  assert.equal(d.has('c'), false);
  assert.equal(d.has('n'), false);
  assert.equal(formatPoints(12), '12');
  assert.equal(formatPoints(12.5), '12.5');
});

test('TtlCache: срок жизни, лимит записей и одна загрузка на всех', async () => {
  const c = new TtlCache<number>(1000, 2);
  c.set('a', 1, 0);
  assert.equal(c.get('a', 999), 1);
  assert.equal(c.get('a', 1000), undefined);
  c.set('a', 1);
  c.set('b', 2);
  c.set('c', 3);
  assert.equal(c.size, 2);
  assert.equal(c.get('a'), undefined);

  let calls = 0;
  const load = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 5));
    return 42;
  };
  const [x, y] = await Promise.all([c.getOrLoad('k', load), c.getOrLoad('k', load)]);
  assert.equal(x, 42);
  assert.equal(y, 42);
  assert.equal(await c.getOrLoad('k', load), 42);
  assert.equal(calls, 1);
});
