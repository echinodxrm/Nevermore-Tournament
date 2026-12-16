import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAutopostText, CAPTION_LIMIT, escapeHtml, findGameWinner, TEXT_LIMIT, type AutopostInput } from '../../src/features/results/results-autopost.text.ts';

const base = (over: Partial<AutopostInput> = {}): AutopostInput => ({
  tournamentTitle: 'Кубок <Ночи>',
  stageName: 'Квалификация',
  groupName: 'Группа A',
  gameNumber: 2,
  gamesPublished: 2,
  gamesTotal: 4,
  winner: { name: 'Team & Co', tag: 'T<C>', points: 22, kills: 12 },
  newRecords: ['Новый рекорд стадии Квалификация: 21 килл за игру'],
  stageRecords: ['Финал — 19 киллов за игру', 'Квалификация — 21 килл за игру'],
  updated: false,
  rows: Array.from({ length: 16 }, (_, i) => ({ rank: i + 1, name: `Команда ${i + 1}`, tag: `T${i + 1}`, total: 60 - i * 2.5, kills: 20 - i, wwcd: i === 0 ? 2 : 0 })),
  url: 'https://nevermore.example/events/cup',
  ...over,
});

test('автопост: экранирует HTML, медали лидерам, прогресс стадии и ссылка', () => {
  const text = buildAutopostText(base(), { maxRows: 25, limit: TEXT_LIMIT });
  assert.match(text, /<b>Кубок &lt;Ночи&gt;<\/b>/);
  assert.match(text, /🍗 <b>WWCD — \[T&lt;C&gt;\] Team &amp; Co<\/b>/);
  assert.match(text, /Игра 2: 22 pts, 12 килл\./);
  assert.match(text, /🔥 Новый рекорд стадии Квалификация: 21 килл за игру/);
  assert.match(text, /🏆 Рекорды стадий:\nФинал — 19 киллов за игру/);
  assert.match(text, /итоги игры 2 \(сыграно 2 из 4\)/);
  assert.match(text, /🥇 Команда 1 — <b>60<\/b> \(20 килл\. · 🍗2\)/);
  assert.match(text, /4\. Команда 4 — <b>52\.5<\/b>/);
  assert.match(text, /Полная таблица: https:\/\/nevermore\.example\/events\/cup/);
  assert.doesNotMatch(text, /итоговая/);
});

test('автопост: подпись к картинке укладывается в 1024 и сокращает список', () => {
  const caption = buildAutopostText(base({ rows: Array.from({ length: 25 }, (_, i) => ({ rank: i + 1, name: 'Очень длинное название команды'.repeat(3), tag: 'X', total: 10, kills: 1, wwcd: 0 })) }), {
    maxRows: 25,
    limit: CAPTION_LIMIT,
  });
  assert.ok(caption.length <= CAPTION_LIMIT);
  assert.match(caption, /…и ещё \d+/);
  // Длинные рекорды стадий не выталкивают WWCD: при нехватке места убираются они
  const long = buildAutopostText(base({ stageRecords: Array.from({ length: 30 }, (_, i) => `Стадия ${i} — ${'x'.repeat(40)}`) }), { maxRows: 3, limit: CAPTION_LIMIT });
  assert.ok(long.length <= CAPTION_LIMIT);
  assert.match(long, /WWCD/);
  assert.doesNotMatch(long, /Рекорды стадий/);
});

test('автопост: последняя игра стадии — пометка «итоговая», без ссылки если её нет', () => {
  const text = buildAutopostText(base({ gamesPublished: 4, gameNumber: 4, url: null, winner: null, updated: true }), { maxRows: 3, limit: TEXT_LIMIT });
  assert.match(text, /таблица итоговая/);
  assert.match(text, /· обновлено/);
  assert.doesNotMatch(text, /Полная таблица/);
  assert.doesNotMatch(text, /WWCD/);
  assert.match(text, /…и ещё 13/);
});

test('escapeHtml и победитель игры', () => {
  assert.equal(escapeHtml('<a&b>'), '&lt;a&amp;b&gt;');
  const rows = [
    { teamId: 'a', perGame: { 1: { place: 3, absent: false }, 2: { place: 1, absent: false } } },
    { teamId: 'b', perGame: { 1: { place: 1, absent: false } } },
  ];
  assert.equal(findGameWinner(rows, 1), 'b');
  assert.equal(findGameWinner(rows, 2), 'a');
  assert.equal(findGameWinner(rows, 3), null);
});
