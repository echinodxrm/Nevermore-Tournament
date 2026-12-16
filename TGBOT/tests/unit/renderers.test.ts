import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderTeamlist } from '../../src/render/teamlist.renderer.ts';
import { renderLobby } from '../../src/render/lobby.renderer.ts';

const at = '2026-11-24T14:30:00Z'; // 17:30 МСК

test('teamlist: шапка, «Entry» для свободных, теги, @капитан, ✓ и 👑', () => {
  const html = renderTeamlist({
    tournamentTitle: 'Nevermore Cup',
    stageName: 'QUALIFICATIONS',
    groupName: 'S18',
    startsAt: at,
    capacity: 3,
    updatedAt: new Date(at),
    slots: [
      { slotNumber: 1, confirmed: true, qualified: true, team: { name: 'Alpha', tag: 'ALP', captainUsername: 'alpha_cap' } },
      { slotNumber: 3, confirmed: false, qualified: false, team: { name: 'Bravo', tag: 'BRV', captainUsername: null } },
    ],
  });
  assert.match(html, /<b>Nevermore Cup<\/b>/);
  assert.match(html, /Date &amp; Time: 24\/11, 17:30 MSK/);
  assert.match(html, /Stage: <b>QUALIFICATIONS<\/b>/);
  assert.match(html, /Group: <b>S18<\/b> · 2\/3 · ✓ 1/);
  assert.match(html, /01\. Alpha \| ALP \| @alpha_cap ✓ 👑/);
  assert.match(html, /02\. Entry/);
  assert.match(html, /03\. Bravo \| BRV\n/);
});

test('teamlist: перевес 19/18 показан, пользовательский текст экранирован', () => {
  const slots = Array.from({ length: 19 }, (_, i) => ({
    slotNumber: i + 1,
    confirmed: false,
    qualified: false,
    team: { name: i === 0 ? '<script>x</script>' : `Team ${i + 1}`, tag: `T${i + 1}`, captainUsername: null },
  }));
  const html = renderTeamlist({ tournamentTitle: 'A & B', stageName: 'Q', groupName: 'A', startsAt: null, capacity: 18, updatedAt: new Date(at), slots });
  assert.match(html, /19\/18 ⚠️ перевес/);
  assert.match(html, /19\. Team 19/);
  assert.equal(html.includes('<script>'), false);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /A &amp; B/);
  assert.match(html, /время уточняется/);
});

test('teamlist: длинный список не превышает лимит Telegram', () => {
  const slots = Array.from({ length: 200 }, (_, i) => ({
    slotNumber: i + 1,
    confirmed: true,
    qualified: true,
    team: { name: 'Очень длинное название команды'.padEnd(48, '!'), tag: 'TAGTAGTAGTAG', captainUsername: 'captain_username_long' },
  }));
  const html = renderTeamlist({ tournamentTitle: 'T', stageName: 'S', groupName: 'G', startsAt: at, capacity: 200, updatedAt: new Date(at), slots });
  assert.ok(html.length <= 4096, `длина ${html.length}`);
  assert.match(html, /…и ещё \d+/);
});

test('лобби: ID и пароль моноширинным, экранирование, автоудаление', () => {
  const html = renderLobby({
    tournamentTitle: 'Cup',
    stageName: '1/4',
    groupName: 'B',
    gameNumber: 2,
    mapName: 'Erangel',
    startsAt: at,
    roomId: '1234567',
    password: 'p<ss',
    autoDeleteMinutes: 15,
  });
  assert.match(html, /ID: <code>1234567<\/code>/);
  assert.match(html, /Пароль: <code>p&lt;ss<\/code>/);
  assert.match(html, /Матч 2 · Erangel/);
  assert.match(html, /удалится через 15 мин/);
  assert.match(renderLobby({ tournamentTitle: 'C', stageName: 'S', groupName: 'G', gameNumber: 1, mapName: null, startsAt: null, roomId: 'abc', password: null, autoDeleteMinutes: null }), /без пароля/);
});
