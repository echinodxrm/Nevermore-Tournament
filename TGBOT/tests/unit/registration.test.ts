import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeRegCallback, inviteKeyboard, inviteText, type InviteView } from '../../src/registration/registration.renderer.ts';
import { parseJob } from '../../src/queue/outbox-job.schemas.ts';
import { miniAppLink, miniAppLinkIfReady } from '../../src/registration/registration.handlers.ts';

const QID = '00000000-0000-4000-8000-000000000001';
const view: InviteView = {
  qualificationId: QID,
  status: 'admitted',
  tournamentTitle: 'Cup <1>',
  stageName: '1/2',
  teamName: 'Alpha',
  teamTag: 'ALP',
  deadline: '2026-12-05T15:00:00Z',
  currentGroupId: null,
  groups: [
    { id: 'g1', name: 'Группа A', startsAt: '2026-12-06T17:00:00Z', capacity: 18, filled: 12 },
    { id: 'g2', name: 'Группа B', startsAt: '2026-12-06T18:00:00Z', capacity: 18, filled: 18 },
  ],
  miniAppUrl: 'https://t.me/bot/app?startapp=reg_x',
  ticketUrl: 'https://nevermore.example/ticket/0123456789abcdef0123456789abcdef',
};

test('приглашение: живая занятость, «мест нет», дедлайн, экранирование', () => {
  const kb = inviteKeyboard(view);
  assert.equal(kb[0]?.[0]?.text, 'Группа A · 12/18 · 20:00');
  assert.ok(kb[1]?.[0]?.text.endsWith('мест нет'));
  assert.deepEqual(kb[0]?.[0], { text: 'Группа A · 12/18 · 20:00', callback_data: `rg:${QID}:0` });
  for (const row of kb) for (const b of row) assert.ok(('callback_data' in b ? Buffer.byteLength(b.callback_data) <= 64 : b.url.startsWith('https://')) && b.text.length <= 64);
  assert.ok(kb.some((row) => row.some((b) => 'url' in b && b.url === view.miniAppUrl)), 'кнопка приложения');
  const text = inviteText(view);
  assert.ok(text.includes('Cup &lt;1&gt;') && text.includes('05/12, 18:00 MSK') && text.includes('<b>1/2</b>'));
  assert.ok(!inviteKeyboard({ ...view, miniAppUrl: null }).some((row) => row.some((b) => 'url' in b)), 'без опубликованного сайта кнопки нет');
  assert.ok(parseJob('send_text', { chat_id: 1, text, keyboard: kb }), 'клавиатура проходит схему очереди');
});

test('зарегистрированная команда: отмечена своя группа; отказавшаяся — только «Обновить»', () => {
  const reg = inviteKeyboard({ ...view, status: 'registered', currentGroupId: 'g2' });
  assert.ok(reg[1]?.[0]?.text.startsWith('✅ Группа B') && !reg[1]?.[0]?.text.includes('мест нет'));
  assert.equal(inviteKeyboard({ ...view, status: 'declined' }).length, 1);
  assert.ok(reg.some((row) => row.some((b) => 'url' in b && b.url === view.ticketUrl)), 'билет у зарегистрированной команды');
  assert.ok(!inviteKeyboard(view).some((row) => row.some((b) => 'url' in b && b.url === view.ticketUrl)), 'до регистрации билета нет');
  assert.match(inviteText({ ...view, status: 'no_show' }), /передано резерву/);
});

test('callback регистрации: только известные формы', () => {
  assert.deepEqual(decodeRegCallback(`rg:${QID}:3`), { type: 'group', qid: QID, index: 3 });
  assert.deepEqual(decodeRegCallback(`ry:${QID}`), { type: 'decline_yes', qid: QID });
  for (const bad of [`rg:${QID}:100`, `rx:${QID}`, 'rg:abc:1', `rs:${QID}:1`, undefined]) assert.equal(decodeRegCallback(bad), null, String(bad));
  assert.ok(parseJob('stage_invite', { chat_id: 5, qualification_id: QID }));
  assert.equal(parseJob('stage_invite', { chat_id: -5, qualification_id: QID }), null);
  assert.equal(miniAppLink({ TELEGRAM_BOT_USERNAME: 'nm_bot', TMA_SHORT_NAME: 'app' }, `reg_${QID}`), `https://t.me/nm_bot/app?startapp=reg_${QID}`);
  assert.equal(miniAppLinkIfReady({ TELEGRAM_BOT_USERNAME: 'nm_bot', TMA_SHORT_NAME: 'app', APP_BASE_URL: 'http://localhost:3000' }, 'reg_x'), null);
  assert.ok(miniAppLinkIfReady({ TELEGRAM_BOT_USERNAME: 'nm_bot', TMA_SHORT_NAME: 'app', APP_BASE_URL: 'https://nevermore.gg' }, 'reg_x'));
});
