import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName, parseSubmission, teamKey } from '../../src/proof/proof-submission.parser.ts';
import { renderProofReport } from '../../src/proof/proof-report.renderer.ts';

const opt = { botUsername: 'echoproofs_bot', maxPlayers: 10 };

test('парсер: команда, игроки, нумерация, дубли, бот, невидимые символы', () => {
  const r = parseSubmission('  Team: NEVER​more  \n\n1. @Player_one\n@player_ONE\n@echoproofs_bot\n- @p_two капитан\nпросто текст\n@pthree ', undefined, opt);
  assert.ok(r.ok);
  assert.equal(r.value.teamName, 'NEVERmore');
  assert.deepEqual(r.value.players.map((p) => p.username), ['Player_one', 'p_two', 'pthree']);
});

test('парсер: ошибки формата и лимиты', () => {
  assert.deepEqual(parseSubmission('@first\n@second', undefined, opt), { ok: false, error: 'no_team' });
  assert.deepEqual(parseSubmission('Team\nбез игроков', undefined, opt), { ok: false, error: 'no_players' });
  assert.deepEqual(parseSubmission('Team\n@aaaa\n@bbbb\n@cccc', undefined, { ...opt, maxPlayers: 2 }), { ok: false, error: 'too_many' });
  assert.deepEqual(parseSubmission(`Team\n${Array.from({ length: 25 }, (_, i) => `@user${i}xx`).join('\n')}`, undefined, { ...opt, maxPlayers: 30 }), { ok: false, error: 'too_long' });
  assert.deepEqual(parseSubmission('   ', undefined, opt), { ok: false, error: 'empty' });
});

test('парсер: упоминание без username даёт ID', () => {
  const text = 'Alpha\nВася\n@petya_x';
  const r = parseSubmission(text, [{ type: 'text_mention', offset: 6, length: 4, user: { id: 555, first_name: 'Вася', is_bot: false } }], opt);
  assert.ok(r.ok);
  assert.deepEqual(r.value.players[0], { username: null, telegramUserId: 555, label: 'Вася' });
});

test('ключ команды и нормализация как на сайте', () => {
  assert.equal(normalizeName('  TEAM   Nevermore '), normalizeName('team nevermore'));
  assert.equal(normalizeName('Ѕ'.normalize('NFKC')).length > 0, true);
  assert.equal(teamKey(null, 'Team  NEVERMORE!'), teamKey(null, 'team nevermore'));
  assert.equal(teamKey('00000000-0000-0000-0000-000000000001', 'x'), 'team:00000000-0000-0000-0000-000000000001');
});

test('отчёт: 4/5 проход, 3/5 нет, дубль, ⏳, экранирование', () => {
  const base = { teamName: 'A<b>', teamMatch: 'matched' as const, total: 5, min: 4, kind: 'submit' as const, botUsername: 'bot' };
  const ok = renderProofReport({
    ...base,
    valid: 4,
    status: 'accepted',
    rows: [
      { label: '@p1', status: 'ok', missing: [] },
      { label: '@p5', status: 'not_subscribed', missing: ['@main', '@scrims'] },
    ],
  });
  assert.ok(ok.includes('A&lt;b&gt;'));
  assert.ok(ok.includes('@p5 — ❌ не подписан на @main, @scrims'));
  assert.ok(ok.endsWith('Подтверждено: 4/5 (минимум 4) — ✅ Проход засчитан'));
  const no = renderProofReport({ ...base, valid: 3, status: 'rejected', rows: [{ label: '@p2', status: 'duplicate', missing: [] }, { label: '@p3', status: 'unknown_id', missing: [] }] });
  assert.ok(no.includes('⚠️ уже в составе другой команды'));
  assert.ok(no.includes('⏳ пока не вижу'));
  assert.ok(no.endsWith('Подтверждено: 3/5 (минимум 4) — ❌ Нет прохода'));
});

test('настройка /proof: каналы, min/max/recheck, ошибки', async () => {
  const { parseProofArgs } = await import('../../src/proof/proof.handlers.ts');
  const ok = parseProofArgs(['@winx_org', '-1001234567890', 'min=3', 'MAX=8', 'recheck=0']);
  assert.ok(ok.ok);
  assert.deepEqual(ok.value, { channels: ['@winx_org', '-1001234567890'], min: 3, max: 8, recheck: 0 });
  assert.equal(parseProofArgs([]).ok, false);
  assert.equal(parseProofArgs(['@chan_one', 'min=5', 'max=4']).ok, false);
  assert.equal(parseProofArgs(['@chan_one', 'drop table']).ok, false);
  assert.equal(parseProofArgs(['@a1234', '@b1234', '@c1234', '@d1234', '@e1234', '@f1234']).ok, false);
});

test('флуд заявками: 4 подряд, пятая — отказ', async () => {
  const { proofAttemptAllowed } = await import('../../src/proof/proof.service.ts');
  const now = 1_000_000;
  assert.deepEqual([1, 2, 3, 4, 5].map(() => proofAttemptAllowed(42, now)), [true, true, true, true, false]);
  assert.equal(proofAttemptAllowed(42, now + 121_000), true);
});

test('игрок из бан-листа показан отдельной строкой', () => {
  const text = renderProofReport({
    teamName: 'Ravens',
    teamMatch: 'matched',
    rows: [{ label: '@smurf', status: 'banned', missing: [] }],
    valid: 0,
    total: 1,
    min: 1,
    status: 'rejected',
    kind: 'submit',
    botUsername: 'bot',
  });
  assert.match(text, /@smurf — 🚫 в бан-листе/);
});
