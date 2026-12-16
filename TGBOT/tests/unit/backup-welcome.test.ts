import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupDue, backupFileName, filesToPrune, parseIdList } from '../../src/backup/backup.helpers.ts';
import { regWelcomeMessage, startBotHint } from '../../src/registration/reg-welcome.renderer.ts';
import { parseJob } from '../../src/queue/outbox-job.schemas.ts';
import { botEnvSchema } from '../../src/config/env.schema.ts';

test('бэкап: раз в сутки после часа запуска по МСК', () => {
  // 02:00 UTC = 05:00 МСК
  assert.equal(backupDue(new Date('2026-12-07T01:00:00Z'), 5, null), false);
  assert.equal(backupDue(new Date('2026-12-07T02:00:00Z'), 5, null), true);
  assert.equal(backupDue(new Date('2026-12-07T10:00:00Z'), 5, '2026-12-07T02:10:00Z'), false);
  assert.equal(backupDue(new Date('2026-12-08T02:30:00Z'), 5, '2026-12-07T02:10:00Z'), true);
  // 22:30 UTC 6 декабря — это уже 7-е по МСК
  assert.equal(backupDue(new Date('2026-12-07T03:00:00Z'), 5, '2026-12-06T22:30:00Z'), false);
  assert.equal(backupFileName(new Date('2026-12-07T02:05:00Z')), 'nevermore-backup-2026-12-07_0505.json.gz');
});

test('бэкап: удаляются только свои старые файлы', () => {
  const now = new Date('2026-12-20T03:00:00Z');
  const names = ['nevermore-backup-2026-12-01_0500.json.gz', 'nevermore-backup-2026-12-19_0500.json.gz', 'важное.docx', 'nevermore-backup-evil.json.gz'];
  assert.deepEqual(filesToPrune(names, now, 14), ['nevermore-backup-2026-12-01_0500.json.gz']);
  assert.deepEqual(parseIdList(' 123456, 123456,987654 '), [123456, 987654]);
  assert.deepEqual(parseIdList(undefined), []);
});

test('бэкап: настройки окружения', () => {
  const base = { TELEGRAM_BOT_TOKEN: '123456:' + 'A'.repeat(35), TELEGRAM_BOT_USERNAME: 'nevermore_bot', NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k'.repeat(40), APP_BASE_URL: 'https://nevermore.skin' };
  const d = botEnvSchema.parse(base);
  assert.equal(d.BACKUP_ENABLED, true);
  assert.equal(d.BACKUP_HOUR_MSK, 5);
  assert.equal(botEnvSchema.parse({ ...base, BACKUP_ENABLED: 'false', BACKUP_TELEGRAM_IDS: '111, 222' }).BACKUP_ENABLED, false);
  assert.ok(!botEnvSchema.safeParse({ ...base, BACKUP_TELEGRAM_IDS: '@owner' }).success);
});

const welcome = {
  teamName: 'QC <TEAM>',
  teamTag: 'QC',
  slot: 5,
  groupId: '11111111-1111-4111-8111-111111111111',
  groupName: 'A1',
  startsAt: '2026-12-07T15:00:00Z',
  stageName: 'Qualifications',
  tournamentTitle: 'MOON LIGHT',
  tournamentSlug: 'moon-light',
  captainChatUrl: 'https://t.me/+abc',
  organizerUrl: null,
};

test('приветствие капитану: в бот — слот, время, тимлист; в капчат — ссылка', () => {
  const bot = regWelcomeMessage(welcome, 'bot', 'https://nevermore.skin');
  assert.match(bot.text, /QC &lt;TEAM&gt;/);
  assert.match(bot.text, /Группа A1, слот 5/);
  assert.match(bot.text, /18:00/);
  assert.deepEqual(bot.keyboard[0], [{ text: '📋 Тимлист группы', callback_data: `tlv:${welcome.groupId}` }]);
  assert.ok(JSON.stringify(bot.keyboard).includes('https://nevermore.skin/events/moon-light'));
  assert.ok(bot.keyboard.flat().every((b) => !('callback_data' in b) || b.callback_data.length <= 64));
  const chat = regWelcomeMessage(welcome, 'chat', null);
  assert.match(chat.text, /капчате/);
  assert.deepEqual(chat.keyboard[0], [{ text: '💬 Капчат турнира', url: 'https://t.me/+abc' }]);
  // Капчат не указан — даже при выборе «капчат» всё приходит в бот
  const noChat = regWelcomeMessage({ ...welcome, captainChatUrl: null }, 'chat', null);
  assert.match(noChat.text, /ID и пароль лобби/);
  assert.match(startBotHint('nevermore_bot', 'cap_1'), /@cap_1, запустите бота @nevermore_bot/);
});

test('очередь: задача reg_welcome проверяется', () => {
  assert.ok(parseJob('reg_welcome', { slot_id: welcome.groupId, chat_id: 123 }));
  assert.equal(parseJob('reg_welcome', { slot_id: 'x', chat_id: 123 }), null);
  assert.equal(parseJob('reg_welcome', { slot_id: welcome.groupId, chat_id: -100 }), null);
});
