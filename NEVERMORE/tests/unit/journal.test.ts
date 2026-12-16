import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildJournal, filterJournal } from '../../src/features/journal/journal.helpers.ts';
import { canInTournament } from '../../src/features/roles/permissions.policy.ts';

test('журнал: события слотов и допуска в одной ленте, дубль «registered» допуска скрыт', () => {
  const events = buildJournal(
    [
      { id: 1, created_at: '2026-12-01T10:00:00Z', kind: 'registered', source: 'qualified', team_name: 'QC TEAM', team_tag: 'qc', captain: 'keribayev', slot_number: 19, group: 'A', stage: 'QF' },
      { id: 2, created_at: '2026-12-01T10:05:00Z', kind: 'confirmed', source: 'manual', team_name: 'QC TEAM', team_tag: 'qc', captain: 'keribayev', slot_number: 19, group: 'A', stage: 'QF' },
      { id: 3, created_at: '2026-12-01T10:06:00Z', kind: 'unknown', source: null, team_name: null, team_tag: null, captain: null, slot_number: null, group: null, stage: null },
    ],
    [
      { id: 7, created_at: '2026-12-01T10:01:00Z', action: 'registered', details: {}, team_name: 'QC TEAM', team_tag: 'qc', stage: 'QF', rolled_back: false },
      { id: 8, created_at: '2026-12-01T10:07:00Z', action: 'declined', details: {}, team_name: 'Deli', team_tag: 'xan', stage: 'QF', rolled_back: false },
      { id: 9, created_at: '2026-12-01T09:00:00Z', action: 'computed', details: { count: 15 }, team_name: null, team_tag: null, stage: 'QF', rolled_back: true },
    ],
  );
  assert.deepEqual(events.map((e) => e.id), ['a8', 's2', 's1', 'a9']);
  assert.equal(events[2]?.note, 'из прошлой стадии');
  assert.equal(events[2]?.where, 'QF · A');
  assert.equal(events[3]?.note, 'команд: 15, отменено');
  assert.equal(events[3]?.tone, 'muted');
  assert.deepEqual(filterJournal(events, 'out').map((e) => e.id), ['a8']);
  assert.deepEqual(filterJournal(events, 'confirm').map((e) => e.id), ['s2']);
});

test('менеджер: регистрация, слоты, пруфы, Telegram — но не результаты, очки, команда и выплаты', () => {
  const actor = { id: 'm', role: 'manager' as const, isActive: true };
  const ctx = { ownerId: 'o', staff: { role: 'manager' as const, permissions: [] } };
  for (const a of ['stages.edit', 'slots.edit', 'proofs.review', 'lobby.edit', 'telegram.publish', 'telegram.broadcast', 'audit.view'] as const) assert.ok(canInTournament(actor, a, ctx), a);
  for (const a of ['results.edit', 'disputes.review', 'staff.manage', 'tournament.edit', 'payments.manage', 'team_contacts.view'] as const) assert.equal(canInTournament(actor, a, ctx), false, a);
  const owner = { id: 'o', role: 'organizer' as const, isActive: true };
  assert.ok(canInTournament(owner, 'payments.manage', { ownerId: 'o', staff: null }));
  assert.equal(canInTournament({ id: 'j', role: 'judge', isActive: true }, 'payments.manage', { ownerId: 'o', staff: { role: 'judge', permissions: [] } }), false);
});
