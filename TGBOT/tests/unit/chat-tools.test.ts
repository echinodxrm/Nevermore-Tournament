import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSlotCommand } from '../../src/chat/slot-command.parser.ts';
import { MessageLog } from '../../src/chat/message-log.service.ts';
import { parseClearCount } from '../../src/chat/clear.handlers.ts';
import { slugify, teamIdentity } from '../../src/chat/team-names.helpers.ts';
import { deriveTag, parseSubmission, parseTeamHeader } from '../../src/proof/proof-submission.parser.ts';
import { ProofAntispam, submissionFingerprint } from '../../src/proof/proof-antispam.policy.ts';

test('слоты: -N, N Название | ТЕГ | @кеп, +v/-v (в том числе кириллическая «в»)', () => {
  assert.deepEqual(parseSlotCommand('-4'), { kind: 'release', slot: 4 });
  assert.deepEqual(parseSlotCommand(' - 12 '), { kind: 'release', slot: 12 });
  assert.deepEqual(parseSlotCommand('+v 4'), { kind: 'vip', slot: 4, on: true });
  assert.deepEqual(parseSlotCommand('-V4'), { kind: 'vip', slot: 4, on: false });
  assert.deepEqual(parseSlotCommand('+в 7'), { kind: 'vip', slot: 7, on: true });
  assert.deepEqual(parseSlotCommand('4 HyperPower | HP | @iamx_o'), { kind: 'put', slot: 4, name: 'HyperPower', tag: 'HP', captain: 'iamx_o' });
  assert.deepEqual(parseSlotCommand('5. Vortex Crush | @zkzmk11'), { kind: 'put', slot: 5, name: 'Vortex Crush', tag: 'VC', captain: 'zkzmk11' });
  // Обычный текст — не команда
  assert.equal(parseSlotCommand('-'), null);
  assert.equal(parseSlotCommand('4 команды осталось'), null);
  assert.equal(parseSlotCommand('-0'), null);
  assert.equal(parseSlotCommand('-999'), null);
  assert.equal(parseSlotCommand('4 Name | TAG\n5 Other | X'), null);
  assert.equal(parseSlotCommand('4 @someone | TAG'), null);
});

test('строка команды и тег по умолчанию', () => {
  assert.deepEqual(parseTeamHeader('HyperPower | HP | @iamx_o'), { name: 'HyperPower', tag: 'HP', captain: 'iamx_o' });
  assert.deepEqual(parseTeamHeader('Команда: Vortex'), { name: 'Vortex', tag: null, captain: null });
  assert.deepEqual(parseTeamHeader('Name | [TAG]'), { name: 'Name', tag: 'TAG', captain: null });
  assert.equal(parseTeamHeader('@player'), null);
  assert.equal(deriveTag('Vortex Crush'), 'VC');
  assert.equal(deriveTag('HyperPower'), 'HYPE');
  assert.equal(deriveTag('  '), 'TEAM');
});

test('заявка с шапкой «Название | ТЕГ | @кеп»: тег и капитан сохраняются, кеп не считается игроком', () => {
  const r = parseSubmission('HyperPower | HP | @iamx_o\n@p_one1\n@p_two2', undefined, { botUsername: 'echoproofs_bot', maxPlayers: 10 });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.value.teamName, 'HyperPower');
  assert.equal(r.value.tag, 'HP');
  assert.equal(r.value.captain, 'iamx_o');
  assert.deepEqual(r.value.players.map((p) => p.username), ['p_one1', 'p_two2']);
  const old = parseSubmission('Team X\n@p_one1', undefined, { botUsername: 'b', maxPlayers: 10 });
  assert.ok(old.ok && old.value.tag === null && old.value.captain === null);
});

test('slug и идентичность команды как на сайте', () => {
  assert.equal(slugify('Монки Еспортс!'), 'monki-esports');
  const id = teamIdentity(' HyperPower ', ' HP ');
  assert.equal(id.name, 'HyperPower');
  assert.equal(id.tag, 'HP');
  assert.match(id.slug, /^hyperpower-[0-9a-f]{4}$/);
  assert.equal(id.nameNorm, 'hyperpower');
});

test('/clear: число по умолчанию 30, пределы', () => {
  assert.equal(parseClearCount(undefined), 30);
  assert.equal(parseClearCount('100'), 100);
  assert.equal(parseClearCount('0'), null);
  assert.equal(parseClearCount('501'), null);
  assert.equal(parseClearCount('abc'), null);
});

test('журнал сообщений: по темам, только 48 часов, «после сообщения»', () => {
  const log = new MessageLog();
  const now = 1_000_000_000_000;
  log.record(-100, 5, 10, now - 49 * 3600_000);
  for (let i = 11; i <= 20; i += 1) log.record(-100, 5, i, now);
  log.record(-100, 7, 21, now);
  log.record(42, null, 1, now); // личка не пишется
  assert.deepEqual(log.pick(-100, 5, { count: 3 }, now), [20, 19, 18]);
  assert.deepEqual(log.pick(-100, 5, { afterId: 17 }, now), [20, 19, 18]);
  assert.equal(log.pick(-100, 5, { count: 100 }, now).includes(10), false);
  assert.deepEqual(log.pick(-100, 7, { count: 5 }, now), [21]);
  assert.deepEqual(log.pick(42, null, { count: 5 }, now), []);
  log.forget(-100, 5, [20, 19]);
  assert.deepEqual(log.pick(-100, 5, { count: 2 }, now), [18, 17]);
});

test('антиспам пруфов: дубль, пауза 20 с с одним предупреждением, замена отчёта', () => {
  const a = new ProofAntispam();
  const t0 = 1_000_000;
  const f = submissionFingerprint('Team\n@a1234\n@b1234');
  assert.equal(a.check('c:1', 7, f, t0), 'ok');
  assert.equal(a.check('c:1', 8, submissionFingerprint('team  @a1234 @b1234'), t0 + 1000), 'duplicate');
  assert.equal(a.check('c:1', 7, submissionFingerprint('Team\n@a1234\n@c1234'), t0 + 5000), 'cooldown');
  assert.equal(a.check('c:1', 7, submissionFingerprint('Team\n@a1234\n@d1234'), t0 + 8000), 'cooldown_silent');
  assert.equal(a.check('c:1', 7, submissionFingerprint('Team\n@a1234\n@e1234'), t0 + 25_000), 'ok');
  assert.equal(a.check('c:2', 7, f, t0 + 1000), 'ok');
  a.rememberReport('c:1', 'team:x', 55, t0);
  assert.equal(a.previousReport('c:1', 'team:x', t0 + 60_000), 55);
  assert.equal(a.previousReport('c:1', 'team:x', t0 + 16 * 60_000), null);
  assert.equal(a.previousReport('c:2', 'team:x', t0), null);
});
