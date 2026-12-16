import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entitiesToHtml, htmlToPlain } from '../../src/templates/entities-html.converter.ts';
import { checkTemplate, fillTemplate, parseTemplateKind } from '../../src/templates/template.render.ts';
import { renderTeamlist } from '../../src/render/teamlist.renderer.ts';
import { renderLobby } from '../../src/render/lobby.renderer.ts';

test('entities → HTML: жирный, премиум-эмодзи, ссылка, экранирование, суррогатные пары', () => {
  const text = '🔥 Турнир {турнир} <b>';
  // 🔥 — две UTF-16 единицы: offset/length в UTF-16, как в Telegram
  const html = entitiesToHtml(text, [
    { type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: '5368324170671202286' },
    { type: 'bold', offset: 3, length: 6 },
    { type: 'text_link', offset: 10, length: 8, url: 'https://nevermore.skin' },
  ]);
  assert.equal(html, '<tg-emoji emoji-id="5368324170671202286">🔥</tg-emoji> <b>Турнир</b> <a href="https://nevermore.skin">{турнир}</a> &lt;b&gt;');
  assert.equal(htmlToPlain(html), '🔥 Турнир {турнир} <b>');
});

test('entities → HTML: пересекающиеся entities закрываются корректно, опасные ссылки отброшены', () => {
  const html = entitiesToHtml('abcdef', [
    { type: 'bold', offset: 0, length: 4 },
    { type: 'italic', offset: 2, length: 4 },
    { type: 'text_link', offset: 0, length: 1, url: 'javascript:alert(1)' },
    { type: 'custom_emoji', offset: 1, length: 1, custom_emoji_id: 'x"y' },
  ]);
  assert.equal(html, '<b>ab<i>cd</i></b><i>ef</i>');
});

test('шаблоны: русские и английские подстановки, проверка обязательных и неизвестных', () => {
  assert.equal(parseTemplateKind('тимлист'), 'teamlist');
  assert.equal(parseTemplateKind('айди'), 'lobby');
  assert.equal(parseTemplateKind('что-то'), null);
  assert.deepEqual(checkTemplate('teamlist', '🏆 {турнир}\n{slots}'), { ok: true });
  assert.deepEqual(checkTemplate('teamlist', '{турнир} {foo}'), { ok: false, unknown: ['foo'], missing: ['slots'] });
  assert.equal(fillTemplate('teamlist_row', '{номер}. {команда} {vip}', { n: '04', team: 'A &amp; B', vip: '⭐' }), '04. A &amp; B ⭐');
});

test('тимлист: VIP, поля строки и свой шаблон организатора', () => {
  const base = {
    tournamentTitle: 'Cup',
    stageName: 'Q',
    groupName: 'A',
    startsAt: null,
    capacity: 3,
    updatedAt: new Date('2026-12-01T15:00:00Z'),
    slots: [{ slotNumber: 1, confirmed: true, qualified: false, vip: true, team: { name: 'Hyper<P>', tag: 'HP', captainUsername: 'iamx_o' } }],
  };
  const std = renderTeamlist(base);
  assert.ok(std.includes('01. Hyper&lt;P&gt; | HP | @iamx_o ⭐ ✓'));
  assert.ok(renderTeamlist({ ...base, fields: 'name' }).includes('01. Hyper&lt;P&gt; ⭐ ✓'));
  const custom = renderTeamlist({
    ...base,
    templates: { teamlist: '<tg-emoji emoji-id="1">🏆</tg-emoji> {турнир}\n{слоты}', teamlist_row: '{номер} — {команда}{вип}', teamlist_empty: '{номер} —' },
  });
  assert.equal(custom, '<tg-emoji emoji-id="1">🏆</tg-emoji> Cup\n01 — Hyper&lt;P&gt;⭐\n02 —\n03 —');
});

test('лобби: свой шаблон с ID и паролем моноширинным', () => {
  const out = renderLobby({ tournamentTitle: 'Cup', stageName: 'Q', groupName: 'A', gameNumber: 2, mapName: 'Erangel', startsAt: null, roomId: '123', password: 'p<1', autoDeleteMinutes: null, template: 'Игра {игра} · {карта}\nID {айди} PASS {пароль}' });
  assert.equal(out, 'Игра 2 · Erangel\nID <code>123</code> PASS <code>p&lt;1</code>');
});
