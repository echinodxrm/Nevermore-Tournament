import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, parseNewsBody, readingMinutes, safeHref } from '../../src/features/news/news-body.parser.ts';

test('блоки: абзацы, подзаголовки, списки', () => {
  const b = parseNewsBody('## Расписание\n\nКвалификации каждый\nвечер.\n\n- Группа A — 18:00\n- Группа B — 21:00\nПосле списка абзац');
  assert.deepEqual(
    b.map((x) => x.type),
    ['h', 'p', 'ul', 'p'],
  );
  assert.deepEqual(b[1], { type: 'p', inline: [{ type: 'text', text: 'Квалификации каждый вечер.' }] });
  assert.equal(b[2]?.type === 'ul' ? b[2].items.length : 0, 2);
});

test('жирный и ссылки; опасные схемы остаются текстом', () => {
  assert.deepEqual(parseInline('Призовой **150 000 ₽** тут'), [
    { type: 'text', text: 'Призовой ' },
    { type: 'bold', text: '150 000 ₽' },
    { type: 'text', text: ' тут' },
  ]);
  assert.deepEqual(parseInline('[Регламент](https://t.me/nm/5)'), [{ type: 'link', text: 'Регламент', href: 'https://t.me/nm/5' }]);
  assert.deepEqual(parseInline('Канал: https://t.me/nevermore.'), [
    { type: 'text', text: 'Канал: ' },
    { type: 'link', text: 't.me/nevermore', href: 'https://t.me/nevermore' },
    { type: 'text', text: '.' },
  ]);
  for (const bad of ['[x](javascript:alert(1))', '[x](http://a.b)', '<script>alert(1)</script>', '[x](data:text/html,1)']) {
    assert.ok(parseInline(bad).every((n) => n.type !== 'link'), bad);
  }
  assert.equal(safeHref('https://user:pass@a.b'), null);
  assert.equal(readingMinutes('слово '.repeat(400)), 2);
});
