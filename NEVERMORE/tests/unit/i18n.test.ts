import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DICTIONARIES, isLocalizedPath, monthName, pickLocale } from '../../src/lib/i18n/dictionaries.ts';
import { formatDateRange, formatGroupStart, localTimeHint } from '../../src/lib/helpers.format.ts';

function shape(v: unknown): unknown {
  if (typeof v === 'function') return 'fn';
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape((v as Record<string, unknown>)[k])]));
  return typeof v;
}

test('i18n: английский словарь повторяет русский', () => {
  assert.deepEqual(shape(DICTIONARIES.en), shape(DICTIONARIES.ru));
  assert.equal(DICTIONARIES.ru.common.games(5), '5 игр');
  assert.equal(DICTIONARIES.en.common.games(1), '1 game');
  assert.equal(DICTIONARIES.ru.stats.reliabilityText(9, 10, 2), 'Вышла в лобби в 9 из 10 игр, 2 неявки на стадию.');
  assert.equal(monthName('en', '2026-11'), 'November 2026');
});

test('i18n: выбор языка — cookie, затем браузер; панель всегда по-русски', () => {
  assert.equal(pickLocale('en', 'ru-RU'), 'en');
  assert.equal(pickLocale(null, 'ru-RU,ru;q=0.9,en;q=0.8'), 'ru');
  assert.equal(pickLocale(undefined, 'en-US,en;q=0.9'), 'en');
  assert.equal(pickLocale(undefined, 'en-US;q=0.5,uk;q=0.9'), 'ru');
  assert.equal(pickLocale(undefined, 'de-DE'), 'en');
  assert.equal(pickLocale('xx', ''), 'ru');
  assert.equal(isLocalizedPath('/events/cup'), true);
  assert.equal(isLocalizedPath('/'), true);
  assert.equal(isLocalizedPath('/panel/tournaments'), false);
  assert.equal(isLocalizedPath('/tma'), false);
  assert.equal(isLocalizedPath('/overlay/x'), false);
  assert.equal(isLocalizedPath('/panelist'), true);
});

test('i18n: даты на английском', () => {
  assert.equal(formatDateRange(null, null, 'Europe/Moscow', 'en'), 'Dates to be announced');
  assert.match(formatDateRange('2026-12-01T10:00:00Z', null, 'Europe/Moscow', 'en'), /^from 1 December$/);
  assert.equal(formatGroupStart(null, 'Europe/Moscow', 'en'), 'Time not set');
  assert.match(localTimeHint('2026-12-01T15:00:00Z', 'Asia/Almaty', 'en') ?? '', /^your time 20:00$/);
});
