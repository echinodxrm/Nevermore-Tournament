import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchCommands, type CommandItem } from '../../src/features/command/command-search.ts';

const items: CommandItem[] = [
  { id: 's1', kind: 'section', label: 'Турниры', sub: null, href: '/panel/tournaments' },
  { id: 's2', kind: 'section', label: 'Шаблоны времени', sub: null, href: '/panel/schedule-templates' },
  { id: 't1', kind: 'tournament', label: 'NEVERMORE Winter Cup', sub: 'опубликован', href: '/panel/tournaments/1' },
  { id: 'g1', kind: 'group', label: 'Группа A', sub: 'QUALIFICATIONS — NEVERMORE Winter Cup', href: '/g/1' },
  { id: 'g2', kind: 'group', label: 'Группа B', sub: 'QUALIFICATIONS — Ёлочный кубок', href: '/g/2' },
];

test('пустой запрос — разделы и турниры без групп', () => {
  assert.deepEqual(searchCommands(items, '  ').map((i) => i.id), ['s1', 's2', 't1']);
});

test('все слова в любом порядке, ё = е, совпадение с началом выше', () => {
  assert.deepEqual(searchCommands(items, 'winter группа').map((i) => i.id), ['g1']);
  assert.deepEqual(searchCommands(items, 'елочный').map((i) => i.id), ['g2']);
  assert.deepEqual(searchCommands(items, 'тур').map((i) => i.id)[0], 's1');
  assert.deepEqual(searchCommands(items, 'cup').map((i) => i.id), ['t1', 'g1']);
  assert.equal(searchCommands(items, 'нет такого').length, 0);
});
