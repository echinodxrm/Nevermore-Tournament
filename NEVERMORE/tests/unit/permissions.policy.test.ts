import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  can,
  canInTournament,
  canDeleteTeam,
  canEditTeam,
  canViewTeamContacts,
  PLATFORM_ACTIONS,
  TOURNAMENT_ACTIONS,
  type Actor,
  type TournamentContext,
} from '../../src/features/roles/permissions.policy.ts';

const owner: Actor = { id: 'owner', role: 'owner', isActive: true };
const orgA: Actor = { id: 'org-a', role: 'organizer', isActive: true };
const orgB: Actor = { id: 'org-b', role: 'organizer', isActive: true };
const judge: Actor = { id: 'judge', role: 'judge', isActive: true };
const assistant: Actor = { id: 'asst', role: 'assistant', isActive: true };

const tournamentOfA: TournamentContext = { ownerId: 'org-a', staff: null };

test('владелец платформы может всё в любом турнире', () => {
  for (const a of TOURNAMENT_ACTIONS) assert.equal(canInTournament(owner, a, tournamentOfA), true, a);
  for (const a of PLATFORM_ACTIONS) assert.equal(can(owner, a), true, a);
});

test('IDOR: организатор B не может ничего в турнире организатора A', () => {
  for (const a of TOURNAMENT_ACTIONS) {
    assert.equal(canInTournament(orgA, a, tournamentOfA), true, `A: ${a}`);
    assert.equal(canInTournament(orgB, a, tournamentOfA), false, `B: ${a}`);
  }
});

test('организатор не управляет аккаунтами и глобальным шаблоном', () => {
  assert.equal(can(orgA, 'accounts.manage'), false);
  assert.equal(can(orgA, 'audit.view_all'), false);
  assert.equal(can(orgA, 'points_template.global.manage'), false);
  assert.equal(can(orgA, 'tournament.create'), true);
});

test('судья: результаты, пруфы, жалобы, замены — и ничего больше', () => {
  const ctx: TournamentContext = { ownerId: 'org-a', staff: { role: 'judge', permissions: [] } };
  const allowed = new Set(['tournament.view', 'results.edit', 'proofs.review', 'disputes.review', 'roster.replace']);
  for (const a of TOURNAMENT_ACTIONS) assert.equal(canInTournament(judge, a, ctx), allowed.has(a), a);
  assert.equal(canInTournament(judge, 'results.edit', tournamentOfA), false, 'без назначения');
  assert.equal(can(judge, 'tournament.create'), false);
});

test('помощник: только явно выданные права', () => {
  const ctx: TournamentContext = { ownerId: 'org-a', staff: { role: 'assistant', permissions: ['slots.edit'] } };
  assert.equal(canInTournament(assistant, 'tournament.view', ctx), true);
  assert.equal(canInTournament(assistant, 'slots.edit', ctx), true);
  assert.equal(canInTournament(assistant, 'results.edit', ctx), false);
  assert.equal(canInTournament(assistant, 'tournament.delete', { ...ctx, staff: { role: 'assistant', permissions: ['tournament.delete'] } }), false);
});

test('отключённый аккаунт не может ничего', () => {
  const off: Actor = { ...owner, isActive: false };
  for (const a of PLATFORM_ACTIONS) assert.equal(can(off, a), false);
  assert.equal(canInTournament(off, 'tournament.view', tournamentOfA), false);
});

test('SEC-22: из Mini App нельзя управлять аккаунтами', () => {
  assert.equal(can({ ...owner, authMethod: 'tma' }, 'accounts.manage'), false);
  assert.equal(can({ ...owner, authMethod: 'password' }, 'accounts.manage'), true);
  assert.equal(can({ ...orgA, authMethod: 'tma' }, 'panel.enter'), true);
});

test('контакты капитанов: владелец, организатор турнира команды или автор карточки', () => {
  const team = { createdBy: 'org-b', tournamentOwnerIds: ['org-a'] };
  assert.equal(canViewTeamContacts(owner, team), true);
  assert.equal(canViewTeamContacts(orgA, team), true);
  assert.equal(canViewTeamContacts(orgB, team), true);
  assert.equal(canViewTeamContacts({ id: 'org-c', role: 'organizer', isActive: true }, team), false);
  assert.equal(canViewTeamContacts(judge, team), false);
});

test('карточка команды: правят владелец, автор и организатор турнира команды; удаляют владелец и автор', () => {
  const team = { createdBy: 'org-b', tournamentOwnerIds: ['org-a'] };
  const orgC: Actor = { id: 'org-c', role: 'organizer', isActive: true };
  assert.equal(canEditTeam(owner, team), true);
  assert.equal(canEditTeam(orgA, team), true, 'команда играет в турнире A');
  assert.equal(canEditTeam(orgB, team), true, 'автор карточки');
  assert.equal(canEditTeam(orgC, team), false, 'чужая команда: только использовать');
  assert.equal(canEditTeam(judge, team), false);
  assert.equal(canEditTeam(assistant, { createdBy: 'asst', tournamentOwnerIds: [] }), false, 'у помощника нет библиотеки');
  assert.equal(canDeleteTeam(orgA, team), false, 'организатор турнира не удаляет чужую карточку');
  assert.equal(canDeleteTeam(orgB, team), true);
  assert.equal(canDeleteTeam(owner, team), true);
  assert.equal(canDeleteTeam({ ...orgB, isActive: false }, team), false);
});
