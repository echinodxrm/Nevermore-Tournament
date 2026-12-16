import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GROUP_ADMIN_COMMANDS,
  ORGANIZER_PRIVATE_COMMANDS,
  PLAYER_PRIVATE_COMMANDS,
  homeLinks,
  organizerHomeKeyboard,
  organizerHomeText,
  playerHelpText,
  playerHomeKeyboard,
  playerHomeText,
  publicSiteUrl,
} from '../../src/render/home.renderer.ts';
import { parseJob } from '../../src/queue/outbox-job.schemas.ts';

const ENV_DEV = { APP_BASE_URL: 'http://localhost:3000', TELEGRAM_BOT_USERNAME: 'echoproofs_bot', TMA_SHORT_NAME: 'app' };
const ENV_PROD = { ...ENV_DEV, APP_BASE_URL: 'https://nevermore.gg/' };

test('кнопки-ссылки только для опубликованного сайта', () => {
  for (const bad of ['http://localhost:3000', 'https://localhost', 'https://127.0.0.1:3000', 'http://nevermore.gg', 'https://192.168.1.5', 'not a url']) {
    assert.equal(publicSiteUrl(bad), null, bad);
  }
  assert.equal(publicSiteUrl('https://nevermore.gg/'), 'https://nevermore.gg');
  assert.deepEqual(homeLinks(ENV_DEV), { site: null, miniApp: null });
  assert.deepEqual(homeLinks(ENV_PROD), { site: 'https://nevermore.gg', miniApp: 'https://t.me/echoproofs_bot/app' });
  const devKb = playerHomeKeyboard(homeLinks(ENV_DEV));
  assert.ok(devKb.every((row) => row.every((b) => !('url' in b))), 'в разработке — без ссылок');
});

test('главное меню игрока и организатора проходит схему очереди', () => {
  const links = homeLinks(ENV_PROD);
  for (const [text, keyboard] of [
    [playerHomeText('<Артём>', { requeued: 2, resumed: 0 }), playerHomeKeyboard(links)],
    [organizerHomeText('Ира', { requeued: 0, resumed: 1 }), organizerHomeKeyboard(links)],
  ] as const) {
    assert.ok(parseJob('send_text', { chat_id: 1, text, keyboard }), 'схема');
    assert.ok(text.length < 4096);
  }
  assert.ok(playerHomeText('<Артём>', { requeued: 2, resumed: 0 }).includes('&lt;Артём&gt;'), 'имя экранируется');
  assert.ok(playerHomeText('A', { requeued: 2, resumed: 0 }).includes('ждали вас: 2'));
  // Игрок не видит команд организатора ни в тексте, ни в меню
  for (const t of [playerHomeText('A', { requeued: 0, resumed: 0 }), playerHelpText()]) assert.ok(!/\/teamlist|\/id |\/link|\/unlink|\/recheck/.test(t), t);
  const player = PLAYER_PRIVATE_COMMANDS.map((c) => c.command);
  for (const c of ['teamlist', 'id', 'proof', 'link', 'unlink', 'panel']) assert.ok(!player.includes(c), c);
  assert.ok(ORGANIZER_PRIVATE_COMMANDS.some((c) => c.command === 'unlink'));
  assert.ok(GROUP_ADMIN_COMMANDS.every((c) => /^[a-z]{2,32}$/.test(c.command) && c.description.length <= 256));
});

test('url-кнопки: только https, без лишних полей', () => {
  const ok = { chat_id: 1, text: 'x', keyboard: [[{ text: 'Сайт', url: 'https://nevermore.gg/panel' }]] };
  assert.ok(parseJob('send_text', ok));
  for (const url of ['http://nevermore.gg', 'tg://resolve?domain=x', 'javascript:alert(1)']) {
    assert.equal(parseJob('send_text', { ...ok, keyboard: [[{ text: 'x', url }]] }), null, url);
  }
  assert.equal(parseJob('send_text', { ...ok, keyboard: [[{ text: 'x', url: 'https://a.b', callback_data: 'y' }]] }), null, 'смешанная кнопка');
});
