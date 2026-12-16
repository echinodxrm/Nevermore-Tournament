import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ByteLruCache, SAFE_PUBLIC_PATH, mediaContentType } from '../../src/lib/media-cache.ts';

const buf = (n: number) => new ArrayBuffer(n);

test('LRU по байтам: вытесняет давно не нужные, большие файлы не кладёт', () => {
  const c = new ByteLruCache(100, 60);
  c.set('a', buf(40));
  c.set('b', buf(40));
  assert.ok(c.get('a')); // a стал свежим
  c.set('c', buf(40)); // 120 > 100 → вытесняется b
  assert.equal(c.get('b'), undefined);
  assert.ok(c.get('a') && c.get('c'));
  c.set('big', buf(61));
  assert.equal(c.get('big'), undefined);
  assert.deepEqual(c.size, { items: 2, bytes: 80 });
});

test('пути и типы публичных файлов', () => {
  for (const ok of ['teams/0f0e0d0c-0b0a-4908-8706-050403020100.webp', 'tournaments/abc.png', 'headers/x-1.jpg']) assert.ok(SAFE_PUBLIC_PATH.test(ok), ok);
  for (const bad of ['../etc/passwd', 'teams/../x.png', 'teams/x.svg', 'teams/X.png', '/teams/x.png', 'teams//x.png', 'x.png?a=1']) assert.equal(SAFE_PUBLIC_PATH.test(bad), false, bad);
  assert.equal(mediaContentType('a/b.webp'), 'image/webp');
  assert.equal(mediaContentType('a/b.jpeg'), 'image/jpeg');
  assert.equal(mediaContentType('a/b.gif'), null);
});
