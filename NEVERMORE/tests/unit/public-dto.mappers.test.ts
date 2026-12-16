import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findForbiddenKeys,
  toPublicMatch,
  toPublicStage,
  toPublicStandings,
  toPublicTournament,
  type StageRowForPublic,
  type TournamentRowForPublic,
} from '../../src/features/public/public-dto.mappers.ts';

const url = (p: string | null) => (p ? `https://cdn.example/${p}` : null);

/** Строки «как из БД» с приватными полями: они не должны просочиться в публичный ответ (SEC-18). */
const tournamentRow: TournamentRowForPublic = {
  id: 't1',
  slug: 'cup',
  title: 'Cup',
  description: 'desc',
  banner_path: 'banners/cup.png',
  publish_status: 'published',
  is_visible: true,
  status: 'live',
  starts_at: '2026-11-28T15:00:00Z',
  ends_at: null,
  prize_text: '50k',
  format_text: 'TPP',
  owner_id: 'secret-owner',
  autopost_enabled: true,
};

const stageRow: StageRowForPublic = {
  id: 's1',
  name: 'QUALIFICATIONS',
  position: 0,
  status: 'running',
  is_final: false,
  games_count: 3,
  points_snapshot: { secret: true },
  groups: [
    {
      id: 'g1',
      name: 'A',
      position: 0,
      capacity: 2,
      status: 'collecting',
      starts_at: null,
      map_name: 'Erangel',
      banner_path: 'x',
      group_slots: [
        {
          slot_number: 2,
          confirmed_at: null,
          ticket_token: 'f'.repeat(32),
          teams: { id: 'tm2', slug: 'b', name: 'B', tag: 'B', logo_path: null, note: 'private', created_by: 'org', team_captains: [{ username: 'cap', telegram_user_id: 1 }] },
        },
        { slot_number: 1, confirmed_at: '2026-11-28T10:00:00Z', ticket_token: 'e'.repeat(32), teams: { id: 'tm1', slug: 'a', name: 'A', tag: 'A', logo_path: 'logos/a.png' } },
        { slot_number: 3, confirmed_at: null, ticket_token: 'd'.repeat(32), teams: { id: 'tm3', slug: 'c', name: 'C', tag: 'C', logo_path: null } },
      ],
    },
  ],
};

test('публичный турнир не содержит запрещённых полей', () => {
  const t = toPublicTournament(tournamentRow, 3, url);
  assert.ok(t);
  assert.deepEqual(findForbiddenKeys(t), []);
  assert.equal(JSON.stringify(t).includes('secret-owner'), false);
});

test('черновик и скрытый турнир наружу не отдаются', () => {
  assert.equal(toPublicTournament({ ...tournamentRow, publish_status: 'draft' }, 0, url), null);
  assert.equal(toPublicTournament({ ...tournamentRow, is_visible: false }, 0, url), null);
});

test('стадия: без капитанов, токенов билетов и заметок; слоты по порядку; перевес отмечен', () => {
  const s = toPublicStage(stageRow, url);
  assert.deepEqual(findForbiddenKeys(s), []);
  const json = JSON.stringify(s);
  for (const leak of ['ffffffff', 'private', '"cap"', 'points_snapshot', 'secret']) assert.equal(json.includes(leak), false, leak);
  const g = s.groups[0];
  assert.ok(g);
  assert.deepEqual(g.slots.map((x) => x.slotNumber), [1, 2, 3]);
  assert.equal(g.filled, 3);
  assert.equal(g.overCapacity, true);
  assert.equal(g.slots[0]?.confirmed, true);
});

test('матч скрытого турнира не попадает в расписание', () => {
  const base = { id: 'm1', starts_at: '2026-11-28T15:00:00Z', status: 'scheduled' as const, map_name: null, game_number: 1, stages: { name: 'Q' }, groups: { name: 'A' } };
  assert.equal(toPublicMatch({ ...base, tournaments: { slug: 'c', title: 'C', publish_status: 'draft', is_visible: false } }), null);
  const m = toPublicMatch({ ...base, tournaments: { slug: 'c', title: 'C', publish_status: 'published', is_visible: true, owner_id: 'x' } });
  assert.ok(m);
  assert.deepEqual(findForbiddenKeys(m), []);
});

test('findForbiddenKeys находит вложенные утечки', () => {
  assert.deepEqual(findForbiddenKeys({ a: [{ b: { telegram_user_id: 1 } }] }), ['$.a[0].b.telegram_user_id']);
});

test('публичная таблица: без id команд, ничьих, ручного порядка и контактов', () => {
  const teams = new Map([
    ['tm1', { id: 'tm1', slug: 'a', name: 'A', tag: 'A', logo_path: 'logos/a.png', note: 'private', created_by: 'org' }],
    ['tm2', { id: 'tm2', slug: 'b', name: 'B', tag: 'B', logo_path: null, team_captains: [{ username: 'cap', telegram_user_id: 7 }] }],
  ]);
  const rows = [
    { teamId: 'tm2', rank: 1, games: 2, wwcd: 1, placementPoints: 16, elimPoints: 9, kills: 9, total: 25, tieUnresolved: true, manualIndex: 0, perGame: { 1: { place: 1 } } },
    { teamId: 'tm1', rank: 2, games: 2, wwcd: 1, placementPoints: 16, elimPoints: 3, kills: 3, total: 19, tieUnresolved: false },
    { teamId: 'unknown', rank: 3, games: 1, wwcd: 0, placementPoints: 0, elimPoints: 0, kills: 0, total: 0 },
  ];
  const t = toPublicStandings({ rows, gamesPublished: 2, updated: true, gamesTotal: 4, projected: new Map([['tm2', 50]]) }, teams, url);
  assert.deepEqual(findForbiddenKeys(t), []);
  const json = JSON.stringify(t);
  for (const leak of ['tm1', 'tm2', 'tieUnresolved', 'manualIndex', 'perGame', 'private', '"cap"', 'unknown']) assert.equal(json.includes(leak), false, leak);
  assert.deepEqual(t.rows.map((r) => [r.rank, r.team.slug, r.total]), [[1, 'b', 25], [2, 'a', 19]]);
  assert.equal(t.updated, true);
  assert.equal(t.gamesTotal, 4);
  assert.deepEqual(t.rows.map((r) => r.projected), [50, null]);
  assert.equal(t.rows[1]?.team.logoUrl, 'https://cdn.example/logos/a.png');
});

test('матч без назначенного времени не попадает в публичное расписание', () => {
  const m = toPublicMatch({
    id: 'm2', starts_at: null, status: 'scheduled', map_name: null, game_number: 1,
    tournaments: { slug: 'c', title: 'C', publish_status: 'published', is_visible: true }, stages: { name: 'Q' }, groups: { name: 'A' },
  });
  assert.equal(m, null);
});

test('каталог: фаза, текущая стадия, заполненность и ближайший старт', async () => {
  const { catalogDetails } = await import('../../src/features/public/public-dto.mappers.ts');
  const now = new Date('2026-12-01T12:00:00Z');
  const team = { id: 'x', slug: 'x', name: 'X', tag: 'X', logo_path: null };
  const stages = [
    { id: 's2', name: 'FINAL', position: 2, status: 'registration' as const, is_final: true, games_count: 6, groups: [{ id: 'g3', name: 'F', position: 1, capacity: 16, status: 'draft' as const, starts_at: '2026-12-05T15:00:00Z', map_name: null, group_slots: [] }] },
    {
      id: 's1', name: 'QUALIFICATIONS', position: 1, status: 'running' as const, is_final: false, games_count: 3,
      groups: [
        { id: 'g1', name: 'A', position: 1, capacity: 18, status: 'running' as const, starts_at: '2026-12-01T11:30:00Z', map_name: null, group_slots: [{ slot_number: 1, confirmed_at: null, teams: team }, { slot_number: 2, confirmed_at: null, teams: null }] },
        { id: 'g2', name: 'B', position: 2, capacity: 18, status: 'draft' as const, starts_at: '2026-12-02T15:00:00Z', map_name: null, group_slots: [{ slot_number: 1, confirmed_at: null, teams: team }] },
      ],
    },
  ];
  const d = catalogDetails('upcoming', stages as never, now);
  assert.equal(d.phase, 'registration');
  assert.equal(d.currentStage, 'QUALIFICATIONS');
  assert.deepEqual(d.stageNames, ['QUALIFICATIONS', 'FINAL']);
  assert.equal(d.slotsFilled, 2);
  assert.equal(d.slotsCapacity, 36);
  assert.equal(d.nextStartAt, '2026-12-02T15:00:00Z');
  assert.equal(catalogDetails('live', stages as never, now).phase, 'live');
  assert.equal(catalogDetails('finished', [], now).phase, 'finished');
  assert.equal(catalogDetails('upcoming', [], now).phase, 'upcoming');
  assert.equal(findForbiddenKeys(d).length, 0);
  // Группа сыграла по времени (3 игры × 35 мин), а «Сыграна» не отмечена — «Ждут итогов»; через 2 суток — нет
  assert.equal(catalogDetails('live', stages as never, new Date('2026-12-01T14:00:00Z')).phase, 'awaiting');
  assert.equal(catalogDetails('live', stages as never, new Date('2026-12-06T14:00:00Z')).phase, 'live');
});
