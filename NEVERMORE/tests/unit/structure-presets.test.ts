import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRUCTURE_PRESETS, stageDays, structureFlow, structureGroupName, suggestGroups } from '../../src/features/stages/structure-presets.ts';

test('готовые форматы сходятся без предупреждений', () => {
  for (const p of STRUCTURE_PRESETS) {
    const flow = structureFlow(p.rows);
    assert.ok(flow.every((f) => f.warning === null), `${p.id}: ${flow.map((f) => f.warning).join(' / ')}`);
    assert.equal(flow.at(-1)?.outgoing, null);
  }
  const [q, sf, f] = structureFlow(STRUCTURE_PRESETS[0]!.rows);
  assert.deepEqual([q!.seats, q!.outgoing, sf!.incoming, sf!.outgoing, f!.incoming], [216, 36, 36, 18, 18]);
});

test('дни: вечер+ночь — две группы в день, стадии идут подряд', () => {
  const flow = structureFlow(STRUCTURE_PRESETS[0]!.rows);
  assert.deepEqual(flow.map((f) => [f.dayOffset, f.days]), [[0, 6], [6, 1], [7, 1]]);
  assert.equal(stageDays({ groups: 12, perSlot: 2, schedule: 'pair:qual' }), 3);
  assert.equal(stageDays({ groups: 3, perSlot: 1, schedule: 'tpl:qual-evening' }), 3);
});

test('предупреждения о местах и подсказка числа групп', () => {
  const rows = structuredClone(STRUCTURE_PRESETS[0]!.rows);
  rows[0]!.advancePerGroup = 4; // 48 проходят в 36 мест
  assert.match(structureFlow(rows)[1]!.warning ?? '', /Проходят 48, а мест 36/);
  rows[0]!.advancePerGroup = 2; // 24 из 36
  assert.match(structureFlow(rows)[1]!.warning ?? '', /24 из 36/);
  assert.equal(suggestGroups(48, 18), 3);
  assert.equal(structureGroupName('FINAL', 1, 0), 'FINAL');
  assert.equal(structureGroupName('QUALIFICATIONS', 30, 27), 'Группа AB');
});
