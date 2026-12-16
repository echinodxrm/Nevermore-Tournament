/**
 * Тестовые данные ТОЛЬКО для разработки (правило 0.2: в рабочем коде фейковых данных нет).
 * Создаёт организатора seed_org, опубликованный турнир с двумя стадиями, группами, 26 командами,
 * перевесом 19/18 в группе A, матчами на сегодня и результатами: игра 1 группы A опубликована,
 * игра 2 сохранена, но не опубликована. Повторный запуск пересоздаёт данные seed-*.
 *
 *   npm run seed -- --yes
 */
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/lib/security/password.crypto.ts';
import { normalizeName } from '../src/lib/slug.helpers.ts';
import { buildPointsSnapshot, DEFAULT_POINTS_CONFIG } from '../src/features/results/points.config.ts';

async function main(): Promise<void> {
  if (!process.argv.includes('--yes')) throw new Error('Добавьте --yes: скрипт удаляет и пересоздаёт данные с префиксом seed-');
  if (process.env.NODE_ENV === 'production') throw new Error('Seed запрещён при NODE_ENV=production');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Задайте NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const must = <T>(res: { data: T | null; error: { message: string } | null }, what: string): T => {
    if (res.error) throw new Error(`${what}: ${res.error.message}`);
    return res.data as T;
  };

  // Очистка прошлого запуска
  must(await db.from('tournaments').delete().like('slug', 'seed-%').select('id'), 'cleanup tournaments');
  must(await db.from('teams').delete().like('slug', 'seed-%').select('id'), 'cleanup teams');

  let org = must(await db.from('app_users').select('id').eq('username', 'seed_org').maybeSingle(), 'find org') as { id: string } | null;
  let password: string | null = null;
  if (!org) {
    password = randomBytes(9).toString('base64url');
    org = must(
      await db
        .from('app_users')
        .insert({ username: 'seed_org', display_name: 'Seed Organizer', password_hash: await hashPassword(password), role: 'organizer', subscription_expires_at: new Date(Date.now() + 30 * 86400000).toISOString() })
        .select('id')
        .single(),
      'create org',
    ) as { id: string };
  }

  const tournament = must(
    await db
      .from('tournaments')
      .insert({
        owner_id: org.id,
        slug: 'seed-nevermore-cup',
        title: 'Nevermore Cup: Осень (seed)',
        description: 'Тестовый турнир для локальной разработки.',
        publish_status: 'published',
        is_visible: true,
        status: 'live',
        starts_at: new Date(Date.now() - 86400000).toISOString(),
        ends_at: new Date(Date.now() + 5 * 86400000).toISOString(),
        prize_text: '50 000 ₽',
        format_text: 'TPP Squad',
      })
      .select('id')
      .single(),
    'tournament',
  ) as { id: string };

  const stages = must(
    await db
      .from('stages')
      .insert([
        {
          tournament_id: tournament.id,
          name: 'QUALIFICATIONS',
          position: 0,
          status: 'running',
          games_count: 3,
          game_interval_minutes: 35,
          map_preset: 'Erangel, Miramar, Sanhok',
          points_snapshot: buildPointsSnapshot(DEFAULT_POINTS_CONFIG, 'Nevermore Standard'),
          points_snapshot_at: new Date().toISOString(),
        },
        { tournament_id: tournament.id, name: 'FINAL', position: 1, status: 'registration', is_final: true, games_count: 6 },
      ])
      .select('id, name'),
    'stages',
  ) as Array<{ id: string; name: string }>;
  const qual = stages.find((s) => s.name === 'QUALIFICATIONS');
  if (!qual) throw new Error('stage missing');

  const today = new Date();
  const mskAt = (h: number, m: number) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), h - 3, m)).toISOString();
  const groups = must(
    await db
      .from('groups')
      .insert([
        { stage_id: qual.id, tournament_id: tournament.id, name: 'Группа A', position: 0, capacity: 18, status: 'running', starts_at: mskAt(19, 0), map_name: 'Erangel' },
        { stage_id: qual.id, tournament_id: tournament.id, name: 'Группа B', position: 1, capacity: 18, status: 'collecting', starts_at: mskAt(20, 30), map_name: 'Miramar' },
      ])
      .select('id, name'),
    'groups',
  ) as Array<{ id: string; name: string }>;

  const teams = must(
    await db
      .from('teams')
      .insert(
        Array.from({ length: 26 }, (_, i) => {
          const name = `Seed Team ${i + 1}`;
          return { slug: `seed-team-${i + 1}`, name, name_normalized: normalizeName(name), tag: `ST${i + 1}`, tag_normalized: normalizeName(`ST${i + 1}`), created_by: org.id };
        }),
      )
      .select('id, slug'),
    'teams',
  ) as Array<{ id: string; slug: string }>;
  const byIndex = (i: number) => teams.find((t) => t.slug === `seed-team-${i + 1}`)?.id;

  const [groupA, groupB] = groups;
  if (!groupA || !groupB) throw new Error('groups missing');
  const slots = [
    ...Array.from({ length: 19 }, (_, i) => ({ group_id: groupA.id, stage_id: qual.id, slot_number: i + 1, team_id: byIndex(i), confirmed_at: i < 15 ? new Date().toISOString() : null })),
    ...Array.from({ length: 7 }, (_, i) => ({ group_id: groupB.id, stage_id: qual.id, slot_number: i + 1, team_id: byIndex(19 + i) })),
  ];
  must(await db.from('group_slots').insert(slots).select('id'), 'slots');

  const matches = must(
    await db
      .from('matches')
      .insert([
        ...[0, 1, 2].map((g) => ({ tournament_id: tournament.id, stage_id: qual.id, group_id: groupA.id, game_number: g + 1, starts_at: mskAt(19, g * 35), map_name: ['Erangel', 'Miramar', 'Sanhok'][g], status: g === 0 ? 'live' : 'scheduled' })),
        ...[0, 1, 2].map((g) => ({ tournament_id: tournament.id, stage_id: qual.id, group_id: groupB.id, game_number: g + 1, starts_at: mskAt(20, 30 + g * 35), map_name: ['Miramar', 'Erangel', 'Vikendi'][g] })),
      ])
      .select('id, group_id, game_number'),
    'matches',
  ) as Array<{ id: string; group_id: string; game_number: number }>;

  // Результаты через ту же RPC, что и панель: игра 1 группы A опубликована, игра 2 — только сохранена
  const groupATeams = Array.from({ length: 19 }, (_, i) => byIndex(i)).filter((id): id is string => !!id);
  for (const gameNumber of [1, 2]) {
    const match = matches.find((m) => m.group_id === groupA.id && m.game_number === gameNumber);
    if (!match) throw new Error('match missing');
    const rows = groupATeams.map((teamId, i) => {
      const place = ((i + gameNumber * 5) % groupATeams.length) + 1;
      return { team_id: teamId, place, kills: Math.max(0, 12 - place + ((i * 7) % 4)), absent: false };
    });
    const saved = must(
      await db.rpc('save_game_results', { p_match_id: match.id, p_rows: rows, p_expected_revision: 0, p_note: null, p_actor: org.id, p_kind: 'save' }),
      `results game ${gameNumber}`,
    ) as { ok: boolean; error?: string };
    if (!saved.ok) throw new Error(`results game ${gameNumber}: ${saved.error ?? 'unknown'}`);
    if (gameNumber === 1) {
      must(await db.from('matches').update({ finalized_revision: 1, finalized_at: new Date().toISOString(), finalize_count: 1 }).eq('id', match.id).select('id'), 'publish game 1');
    }
  }

  console.log(JSON.stringify({ ok: true, tournament: '/events/seed-nevermore-cup', organizer: 'seed_org', password: password ?? '(не изменён)' }));
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
});
