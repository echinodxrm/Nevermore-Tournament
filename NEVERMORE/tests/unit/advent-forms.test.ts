import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCodes, parseRequiredChats } from '../../src/features/advent/advent.types.ts';
import { dayCellStatus, parseAdventState } from '../../src/features/advent/advent.types.ts';

test('каналы адвента: формат строки и лимиты', () => {
  const ok = parseRequiredChats('-1001234567890 | Канал | https://t.me/nevermore\n\n');
  assert.ok(ok.ok && ok.chats.length === 1 && ok.chats[0]?.chat_id === -1001234567890);
  assert.equal(parseRequiredChats('').ok, true);
  assert.equal(parseRequiredChats('-100123 | Канал | https://evil.example').ok, false, 'только t.me');
  assert.equal(parseRequiredChats('abc | Канал | https://t.me/x').ok, false);
  assert.equal(parseRequiredChats(Array(6).fill('-1001234567890 | К | https://t.me/x').join('\n')).ok, false);
});

test('промокоды: по строке, без пробелов, лимит', () => {
  const r = parseCodes(' A1 \nB2\n\n');
  assert.ok(r.ok && r.codes.join(',') === 'A1,B2');
  assert.equal(parseCodes('A B').ok, false);
  assert.equal(parseCodes('').ok, false);
  assert.equal(parseCodes(Array(5001).fill('x').join('\n')).ok, false);
});

test('клетка календаря: открыт, сегодня, догнать, пропущен, закрыт', () => {
  const d = (day: number, opened = false) => ({ day, opened, isFat: false, configured: true, title: null, points: null, tickets: null, promoCode: null, promoMissing: false });
  assert.equal(dayCellStatus(d(3, true), 5, 0), 'opened');
  assert.equal(dayCellStatus(d(5), 5, 0), 'today');
  assert.equal(dayCellStatus(d(6), 5, 0), 'locked');
  assert.equal(dayCellStatus(d(4), 5, 1), 'available');
  assert.equal(dayCellStatus(d(3), 5, 1), 'missed');
});

test('разбор состояния: неактивный сезон и мусор в каналах', () => {
  assert.equal(parseAdventState({ active: false }), null);
  const s = parseAdventState({ active: true, season_id: 's', year: 2026, title: 'A', starts_on: '2026-12-05', days_count: 27, today: 1, catch_up_days: 0, required_chats: [{ bad: 1 }], days: [], totals: {}, badges: [] });
  assert.ok(s && s.requiredChats.length === 0 && s.totals.points === 0);
});
