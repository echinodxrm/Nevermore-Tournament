import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orgProofDecisionSchema, orgSlotActionSchema, toOrgGroup, toOrgProofs, toOrgStage } from '../../src/features/tma/tma-org.helpers.ts';

const U = '11111111-1111-4111-8111-111111111111';

test('Mini App орг: стадия — группы без времени считаются «требует настройки»', () => {
  const s = toOrgStage({
    id: U, name: 'Квалы', position: 1, status: 'registration', isFinal: false, mapPreset: null, gamesCount: 4, gameIntervalMinutes: 30, gameMinutes: null,
    pointsSnapshotAt: null, coverUrl: null, coverPath: null, streamUrl: null, streamEnabled: false,
    groups: [
      { id: 'a', name: 'A', position: 1, capacity: 18, status: 'collecting', startsAt: '2026-12-01T15:00:00Z', mapName: 'Erangel', filled: 19, confirmed: 3, overCapacity: true },
      { id: 'b', name: 'B', position: 2, capacity: 18, status: 'draft', startsAt: null, mapName: null, filled: 0, confirmed: 0, overCapacity: false },
    ],
    totals: { groups: 2, filled: 19, capacity: 36 },
  });
  assert.equal(s.unscheduled, 1);
  assert.equal(s.groups[0]!.filled, 19);
  assert.equal(s.cover, null);
});

test('Mini App орг: слот — капитан только если панель отдала контакты', () => {
  const base = { id: 's1', slotNumber: 3, source: 'manual', confirmedAt: null, isVip: true, paid: false, progress: { kind: 'out' }, overCapacity: false } as const;
  const team = { id: 't', slug: 't', name: 'QC TEAM', tag: 'QC', logoUrl: null, canEdit: true, hasCaptain: true, captainStartedBot: true };
  const board = {
    tournament: { id: U, title: 'Кубок', slug: 'k', ownerId: U },
    stage: { id: U, name: 'Квалы', status: 'registration', gamesCount: 4, mapPreset: null, gameIntervalMinutes: 30, gameMinutes: null },
    group: { id: U, name: 'A', capacity: 18, status: 'collecting', startsAt: null, mapName: null, confirmDeadline: null, autoSlotFrom: 3 },
    slots: [
      { ...base, team: { ...team, captains: [{ id: 'c', username: 'kap', telegramUserId: 1, isPrimary: true }] } },
      { ...base, id: 's2', slotNumber: 4, confirmedAt: '2026-12-01T10:00:00Z', team: { ...team, captains: null } },
      { ...base, id: 's3', slotNumber: 5, progress: null, team: null },
    ],
    cover: null, nextStage: null, filled: 2, confirmed: 1, matches: [], siblings: [],
    can: { editSlots: true, editStages: true, editResults: true, viewContacts: true },
  };
  const g = toOrgGroup(board as unknown as Parameters<typeof toOrgGroup>[0]);
  assert.equal(g.slots[0]!.team!.captain, '@kap');
  assert.equal(g.slots[0]!.vip, true);
  assert.equal(g.slots[0]!.progress, 'out');
  assert.equal(g.slots[1]!.team!.captain, null);
  assert.equal(g.slots[1]!.confirmed, true);
  assert.equal(g.slots[2]!.team, null);
  assert.equal(g.group.autoSlotFrom, 3);
});

test('Mini App орг: проверка входных данных действий', () => {
  assert.ok(orgSlotActionSchema.safeParse({ tournamentId: U, groupId: U, slotId: U, action: 'vip' }).success);
  assert.ok(!orgSlotActionSchema.safeParse({ tournamentId: U, groupId: U, slotId: U, action: 'delete' }).success);
  assert.ok(!orgSlotActionSchema.safeParse({ tournamentId: 'x', groupId: U, slotId: U, action: 'confirm' }).success);
  assert.ok(orgProofDecisionSchema.safeParse({ tournamentId: U, rosterId: U, decision: 'release' }).success);
  assert.ok(!orgProofDecisionSchema.safeParse({ tournamentId: U, rosterId: U, decision: 'ban' }).success);
});

test('Mini App орг: пруфы — проблемные составы отдельно, счётчик остальных', () => {
  const p = toOrgProofs({
    tournament: { title: 'Кубок' },
    rosters: [
      { id: 'r1', teamName: 'A', status: 'ok', updatedAt: '2026-12-01T10:00:00Z', members: [1, 2, 3, 4] },
      { id: 'r2', teamName: 'B', status: 'problem', updatedAt: '2026-12-01T10:00:00Z', members: [1, 2] },
    ],
    attempts: [{ id: 'a1', kind: 'recheck', teamName: 'B', status: 'rejected', valid: 2, total: 4, min: 4, createdAt: '2026-12-01T10:00:00Z' }],
  });
  assert.equal(p.okCount, 1);
  assert.deepEqual(p.problems.map((x) => x.id), ['r2']);
  assert.equal(p.attempts[0]!.recheck, true);
});
