import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidTimezone, parseTmaStartParam, tmaProfileSchema, tmaRegisterSchema } from '../../src/features/tma/tma-player.schemas.ts';
import { registrationStatus, slotPips, untilText } from '../../src/features/tma/tma-view.helpers.ts';

const QID = '0f0e0d0c-0b0a-4908-8706-050403020100';

test('start_param: только reg_<uuid>', () => {
  assert.deepEqual(parseTmaStartParam(`reg_${QID}`), { kind: 'reg', qualificationId: QID });
  assert.deepEqual(parseTmaStartParam(`lfg_${QID}`), { kind: 'lfg', postId: QID });
  for (const bad of [null, '', 'reg_', `reg_${QID}x`, `login_${QID}`, `reg_${QID.toUpperCase()}`]) assert.equal(parseTmaStartParam(bad), null, String(bad));
});

test('профиль: пустые поля → null, PUBG ID и часовой пояс проверяются', () => {
  const ok = tmaProfileSchema.parse({ gameNick: '  Ra1n ', pubgId: '', publicDisplayName: '', timezone: 'Asia/Almaty' });
  assert.deepEqual(ok, { gameNick: 'Ra1n', pubgId: null, publicDisplayName: null, timezone: 'Asia/Almaty', notifications: true });
  assert.equal(tmaProfileSchema.parse({ timezone: 'Europe/Moscow', notifications: false }).notifications, false);
  assert.equal(tmaProfileSchema.safeParse({ pubgId: '12ab45', timezone: 'Europe/Moscow' }).success, false);
  assert.equal(tmaProfileSchema.safeParse({ pubgId: '1234', timezone: 'Europe/Moscow' }).success, false);
  assert.equal(tmaProfileSchema.safeParse({ gameNick: 'x'.repeat(33), timezone: 'Europe/Moscow' }).success, false);
  assert.equal(tmaProfileSchema.safeParse({ timezone: 'Mars/Olympus' }).success, false);
  assert.equal(isValidTimezone('Europe/Moscow'), true);
  assert.equal(tmaRegisterSchema.safeParse({ qualificationId: QID, groupId: 'nope' }).success, false);
});

test('слоты: клетки до 25 мест, полоса выше, перевес отдельно', () => {
  const p = slotPips(12, 18);
  assert.equal(p.mode, 'pips');
  if (p.mode === 'pips') assert.deepEqual([p.cells.length, p.cells.filter(Boolean).length, p.overflow], [18, 12, 0]);
  const over = slotPips(19, 18);
  assert.equal(over.overflow, 1);
  assert.deepEqual(slotPips(50, 100), { mode: 'bar', percent: 50, overflow: 0 });
});

test('дедлайн и статус', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  assert.equal(untilText('2026-12-01T10:30:00Z', now), 'через 30 мин');
  assert.equal(untilText('2026-12-01T12:15:00Z', now), 'через 2 ч 15 мин');
  assert.equal(untilText('2026-12-04T10:00:00Z', now), 'через 3 дн');
  assert.equal(untilText('2026-12-01T09:00:00Z', now), 'срок истёк');
  assert.equal(untilText(null, now), null);
  assert.equal(registrationStatus('reserve', 2).label, 'Резерв · №2');
  assert.equal(registrationStatus('registered', null).tone, 'ok');
});
