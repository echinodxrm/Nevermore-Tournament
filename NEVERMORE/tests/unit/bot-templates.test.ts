import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_TEMPLATE_INFO, BOT_TEMPLATE_KINDS, countPremiumEmoji, templatePreview } from '../../src/features/bot-templates/bot-templates.helpers.ts';

test('шаблоны бота: превью без тегов, премиум-эмодзи считаются', () => {
  const html = '<tg-emoji emoji-id="1">🏆</tg-emoji> <b>{турнир}</b> &lt;3 <tg-emoji emoji-id="2">🔥</tg-emoji>';
  assert.equal(templatePreview(html), '🏆 {турнир} <3 🔥');
  assert.equal(countPremiumEmoji(html), 2);
  assert.equal(countPremiumEmoji('<b>x</b>'), 0);
});

test('шаблоны бота: у каждого вида есть команда, пример и подстановки из примера известны', () => {
  assert.equal(BOT_TEMPLATE_KINDS.length, 6);
  for (const kind of BOT_TEMPLATE_KINDS) {
    const info = BOT_TEMPLATE_INFO[kind];
    assert.ok(info.command.startsWith('/template '));
    for (const used of info.example.match(/\{[^}]+\}/g) ?? []) assert.ok(info.fields.includes(used), `${kind}: ${used}`);
  }
});
