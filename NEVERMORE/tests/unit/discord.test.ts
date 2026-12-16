import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlToDiscord, isDiscordWebhook, maskWebhook } from '../../src/features/discord/discord.helpers.ts';

const URL_OK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_-0123456789';

test('Discord: только адреса вебхуков Discord', () => {
  assert.ok(isDiscordWebhook(URL_OK));
  assert.ok(isDiscordWebhook(URL_OK.replace('discord.com', 'discordapp.com')));
  assert.ok(!isDiscordWebhook(URL_OK.replace('https:', 'http:')));
  assert.ok(!isDiscordWebhook('https://discord.com.evil.example/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz'));
  assert.ok(!isDiscordWebhook('https://169.254.169.254/api/webhooks/1/x'));
  assert.ok(!isDiscordWebhook(`${URL_OK}?wait=true`));
  assert.equal(maskWebhook(URL_OK), '…/webhooks/123456789012345678/••••6789');
});

test('Discord: HTML Telegram → markdown, без массовых упоминаний', () => {
  assert.equal(htmlToDiscord('🍗 <b>WWCD — [A&amp;B] &lt;Team&gt;</b>\n@everyone'), '🍗 **WWCD — [A&B] <Team>**\n@​everyone');
  assert.equal(htmlToDiscord('x'.repeat(3000)).length, 2000);
});
