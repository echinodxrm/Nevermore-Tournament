import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adventKeyboard, adventText, cellStatus, decodeAdventCallback, parseAdventView, rewardText } from '../../src/render/advent.renderer.ts';
import { hashLoginNonce, loginNonceFromStart } from '../../src/security/tg-login.crypto.ts';
import { parseJob } from '../../src/queue/outbox-job.schemas.ts';

const raw = {
  active: true,
  title: 'Адвент <2026>',
  year: 2026,
  days_count: 27,
  today: 5,
  catch_up_days: 1,
  required_chats: [{ chat_id: -1001, title: 'Канал', url: 'https://t.me/x' }, { chat_id: -1002, title: 'Плохой', url: 'https://evil.example' }],
  notify: true,
  days: Array.from({ length: 27 }, (_, i) => ({ day: i + 1, is_fat: i + 1 === 7, configured: true, opened: i + 1 === 2, title: i + 1 === 2 ? 'Второй' : null })),
  totals: { opened: 1, points: 20, tickets: 1 },
  badges: [{ title: 'Снежинка', emoji: '❄️' }],
};

test('адвент в боте: разбор состояния, ссылки только на t.me', () => {
  const v = parseAdventView(raw);
  assert.ok(v);
  assert.equal(v.requiredChats.length, 1);
  assert.equal(parseAdventView({ active: false }), null);
  const text = adventText(v, 'https://site.example');
  assert.ok(text.includes('Адвент &lt;2026&gt;'), 'название экранировано');
  assert.ok(text.includes('https://site.example/advent'));
  assert.ok(!text.includes('evil.example'));
});

test('клавиатура: 27 дней по 7 в ряд + служебный ряд, проходит схему очереди', () => {
  const v = parseAdventView(raw);
  assert.ok(v);
  const kb = adventKeyboard(v);
  assert.equal(kb.length, 5);
  assert.equal(kb[0]?.length, 7);
  assert.equal(kb[0]?.[1]?.text, '✅2');
  assert.equal(kb[0]?.[4]?.text, '🎁5');
  assert.equal(kb[0]?.[3]?.text, '📦4', 'догоняющий день');
  assert.equal(kb[0]?.[2]?.text, '▫️3', 'пропущенный');
  assert.equal(kb[0]?.[6]?.text, '🔒🔥7', 'особый закрытый');
  for (const row of kb) for (const b of row) assert.ok(Buffer.byteLength(b.callback_data) <= 64);
  const job = parseJob('send_text', { chat_id: 1, text: 'x', keyboard: kb });
  assert.ok(job, 'клавиатура адвента проходит схему send_text');
});

test('callback адвента: только известные действия и дни 1–31', () => {
  assert.deepEqual(decodeAdventCallback('adv:o:27'), { type: 'open', day: 27 });
  assert.deepEqual(decodeAdventCallback('adv:g'), { type: 'grid' });
  assert.deepEqual(decodeAdventCallback('adv:n:0'), { type: 'notify', on: false });
  for (const bad of ['adv:o:0', 'adv:o:32', 'adv:o:1;', 'adv:x', 'tl_t:1', undefined]) assert.equal(decodeAdventCallback(bad), null, String(bad));
  assert.equal(cellStatus({ day: 9, isFat: false, configured: true, opened: false, title: null, promoCode: null }, 5, 0), 'locked');
});

test('награда: промокод в code, текст экранирован', () => {
  const t = rewardText({ day: 3, title: '<b>x</b>', description: null, points: 10, tickets: 2, badge: { title: 'Ёлка', emoji: '🎄' }, promoCode: 'AB<1>', promoMissing: false });
  assert.ok(t.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(t.includes('<code>AB&lt;1&gt;</code>'));
  assert.ok(t.includes('+2 🎟'));
});

test('вход на сайт: формат /start и хэш как на сайте', () => {
  const nonce = 'A'.repeat(43);
  assert.equal(loginNonceFromStart(`login_${nonce}`), nonce);
  assert.equal(loginNonceFromStart('login_short'), null);
  assert.equal(loginNonceFromStart('advent'), null);
  assert.equal(hashLoginNonce('abc'), 'f6e80da58bbee31c0bf9203a83d1e365f7251b3de8bd3b66deacd41dda170ed7');
});

test('задачи адвента: схемы payload', () => {
  assert.ok(parseJob('advent_reward', { chat_id: 5, open_id: '00000000-0000-0000-0000-000000000001' }));
  assert.equal(parseJob('advent_reward', { chat_id: -5, open_id: 'x' }), null, 'награда только в личку');
  assert.ok(parseJob('advent_daily', { chat_id: 5, day: 31 }));
  assert.equal(parseJob('advent_daily', { chat_id: 5, day: 32 }), null);
});

test('картинка итогов: только PNG из renders/, в любой чат', () => {
  assert.ok(parseJob('send_photo', { chat_id: -1001, thread_id: 5, storage_path: 'renders/00000000-0000-0000-0000-000000000001.png' }));
  assert.equal(parseJob('send_photo', { chat_id: -1001, storage_path: 'templates/00000000-0000-0000-0000-000000000001.png' }), null, 'фоны шаблонов боту не отдаются');
  assert.equal(parseJob('send_photo', { chat_id: -1001, storage_path: 'renders/../secret.png' }), null);
});

test('ID и пароль в личку: только положительный chat_id', () => {
  assert.ok(parseJob('lobby_dm', { match_id: '00000000-0000-0000-0000-000000000001', chat_id: 77 }));
  assert.equal(parseJob('lobby_dm', { match_id: '00000000-0000-0000-0000-000000000001', chat_id: -77 }), null);
});
