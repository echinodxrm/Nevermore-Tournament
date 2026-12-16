import 'server-only';
import { randomBytes } from 'node:crypto';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { participantCode, runDraw, seedHash } from '@/features/advent/advent-draw.calculator';
import { requiredChatSchema, type RequiredChat } from '@/features/advent/advent.types';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

const escapeHtml = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Панель владельца «Адвент»: сезон, дни, значки, пулы промокодов, розыгрыш, статистика. */

function requireManager(user: SessionUser): void {
  if (!can(toActor(user), 'advent.manage')) throw new AppError('forbidden');
}

function audit(user: SessionUser, meta: RequestMeta, action: string, objectId: string | null, after?: Record<string, unknown>) {
  return writeAudit({ actorUserId: user.id, actorRole: user.role, action, objectType: 'advent', objectId, after: after ?? null, ip: meta.ip, userAgent: meta.userAgent });
}

export type AdminSeason = {
  id: string;
  year: number;
  title: string;
  startsOn: string;
  daysCount: number;
  isEnabled: boolean;
  catchUpDays: number;
  fatWindowDays: number;
  requiredChats: RequiredChat[];
  drawWinnersCount: number;
  seedHash: string | null;
  drawnAt: string | null;
};

export type AdminDay = {
  dayNumber: number;
  title: string | null;
  description: string | null;
  points: number;
  tickets: number;
  badgeId: string | null;
  promoPoolId: string | null;
  isFat: boolean;
  opens: number;
};

export type AdminPool = { id: string; title: string; total: number; free: number };
export type AdminBadge = { id: string; code: string; title: string; emoji: string; holders: number };
export type AdminWinner = { place: number; code: string; tickets: number; telegramUserId: number; name: string | null; username: string | null };

export type AdventAdmin = {
  seasons: Array<{ id: string; year: number; isEnabled: boolean }>;
  season: AdminSeason | null;
  today: number | null;
  days: AdminDay[];
  badges: AdminBadge[];
  pools: AdminPool[];
  stats: { participants: number; opens: number; notify: number; ticketsTotal: number };
  winners: AdminWinner[];
};

type SeasonRow = {
  id: string;
  year: number;
  title: string;
  starts_on: string;
  days_count: number;
  is_enabled: boolean;
  catch_up_days: number;
  fat_window_days: number;
  required_chats: unknown;
  draw_winners_count: number;
  draw_seed_hash: string | null;
  drawn_at: string | null;
  draw_result: { winners?: Array<{ place: number; code: string; tickets: number }>; winnerIds?: number[] } | null;
};

const SEASON_COLUMNS =
  'id, year, title, starts_on, days_count, is_enabled, catch_up_days, fat_window_days, required_chats, draw_winners_count, draw_seed_hash, drawn_at, draw_result';

export async function getAdventAdmin(user: SessionUser, year: number | null): Promise<AdventAdmin> {
  requireManager(user);
  const db = getDb();
  const seasons = unwrap(await db.from('advent_seasons').select('id, year, is_enabled').order('year', { ascending: false }), 'advent.seasons') as Array<{
    id: string;
    year: number;
    is_enabled: boolean;
  }>;
  const pick = (year !== null ? seasons.find((s) => s.year === year) : null) ?? seasons[0] ?? null;
  const badgesRaw = unwrap(await db.from('badges').select('id, code, title, emoji, tg_user_badges(count)').order('created_at'), 'advent.badges') as unknown as Array<{
    id: string;
    code: string;
    title: string;
    emoji: string;
    tg_user_badges: Array<{ count: number }> | null;
  }>;
  const badges = badgesRaw.map((b) => ({ id: b.id, code: b.code, title: b.title, emoji: b.emoji, holders: b.tg_user_badges?.[0]?.count ?? 0 }));
  const empty = { seasons: seasons.map((s) => ({ id: s.id, year: s.year, isEnabled: s.is_enabled })), badges };
  if (!pick) return { ...empty, season: null, today: null, days: [], pools: [], stats: { participants: 0, opens: 0, notify: 0, ticketsTotal: 0 }, winners: [] };

  const [seasonRes, daysRes, poolsRes, opensRes, partRes, todayRes, ticketsRes] = await Promise.all([
    db.from('advent_seasons').select(SEASON_COLUMNS).eq('id', pick.id).single(),
    db.from('advent_days').select('day_number, title, description, points, tickets, badge_id, promo_pool_id, is_fat').eq('season_id', pick.id).order('day_number'),
    db.from('advent_promo_pools').select('id, title, advent_promo_codes(claimed_by)').eq('season_id', pick.id).order('created_at'),
    db.from('advent_opens').select('day_number').eq('season_id', pick.id).limit(100000),
    db.from('advent_participants').select('notify').eq('season_id', pick.id).limit(100000),
    db.rpc('advent_today', { p_season_id: pick.id }),
    db.rpc('advent_ticket_totals', { p_season_id: pick.id }),
  ]);
  const s = unwrap(seasonRes, 'advent.season') as SeasonRow;
  const dayRows = unwrap(daysRes, 'advent.days') as Array<{
    day_number: number;
    title: string | null;
    description: string | null;
    points: number;
    tickets: number;
    badge_id: string | null;
    promo_pool_id: string | null;
    is_fat: boolean;
  }>;
  const pools = unwrap(poolsRes, 'advent.pools') as unknown as Array<{ id: string; title: string; advent_promo_codes: Array<{ claimed_by: number | null }> }>;
  const opens = unwrap(opensRes, 'advent.opens') as Array<{ day_number: number }>;
  const parts = unwrap(partRes, 'advent.participants') as Array<{ notify: boolean }>;
  const tickets = unwrap(ticketsRes, 'advent.tickets') as Array<{ telegram_user_id: number; tickets: number }>;
  const chats = requiredChatSchema.array().safeParse(s.required_chats);

  const opensByDay = new Map<number, number>();
  for (const o of opens) opensByDay.set(o.day_number, (opensByDay.get(o.day_number) ?? 0) + 1);
  const days: AdminDay[] = [];
  for (let n = 1; n <= s.days_count; n += 1) {
    const d = dayRows.find((x) => x.day_number === n);
    days.push({
      dayNumber: n,
      title: d?.title ?? null,
      description: d?.description ?? null,
      points: d?.points ?? 0,
      tickets: d?.tickets ?? 0,
      badgeId: d?.badge_id ?? null,
      promoPoolId: d?.promo_pool_id ?? null,
      isFat: d?.is_fat ?? false,
      opens: opensByDay.get(n) ?? 0,
    });
  }

  let winners: AdminWinner[] = [];
  const ids = s.draw_result?.winnerIds ?? [];
  if (s.drawn_at && ids.length > 0) {
    const users = unwrap(await db.from('tg_users').select('telegram_user_id, first_name, last_username').in('telegram_user_id', ids), 'advent.winner_users') as Array<{
      telegram_user_id: number;
      first_name: string | null;
      last_username: string | null;
    }>;
    winners = (s.draw_result?.winners ?? []).map((w, i) => {
      const id = Number(ids[i]);
      const u = users.find((x) => Number(x.telegram_user_id) === id);
      return { ...w, telegramUserId: id, name: u?.first_name ?? null, username: u?.last_username ?? null };
    });
  }

  return {
    ...empty,
    season: {
      id: s.id,
      year: s.year,
      title: s.title,
      startsOn: s.starts_on,
      daysCount: s.days_count,
      isEnabled: s.is_enabled,
      catchUpDays: s.catch_up_days,
      fatWindowDays: s.fat_window_days,
      requiredChats: chats.success ? chats.data : [],
      drawWinnersCount: s.draw_winners_count,
      seedHash: s.draw_seed_hash,
      drawnAt: s.drawn_at,
    },
    today: todayRes.error ? null : Number(todayRes.data),
    days,
    pools: pools.map((p) => ({ id: p.id, title: p.title, total: p.advent_promo_codes.length, free: p.advent_promo_codes.filter((c) => c.claimed_by === null).length })),
    stats: {
      participants: parts.length,
      notify: parts.filter((p) => p.notify).length,
      opens: opens.length,
      ticketsTotal: tickets.reduce((n, t) => n + Number(t.tickets), 0),
    },
    winners,
  };
}

export type SeasonInput = {
  year: number;
  title: string;
  startsOn: string;
  daysCount: number;
  isEnabled: boolean;
  catchUpDays: number;
  fatWindowDays: number;
  drawWinnersCount: number;
  requiredChats: RequiredChat[];
};

export async function saveSeason(user: SessionUser, input: SeasonInput, meta: RequestMeta): Promise<void> {
  requireManager(user);
  const db = getDb();
  if (input.isEnabled) {
    // Одновременно идёт только один сезон: остальные выключаются
    unwrap(await db.from('advent_seasons').update({ is_enabled: false }).neq('year', input.year), 'advent.disable_others');
  }
  unwrap(
    await db.from('advent_seasons').upsert(
      {
        year: input.year,
        title: input.title,
        starts_on: input.startsOn,
        days_count: input.daysCount,
        is_enabled: input.isEnabled,
        catch_up_days: input.catchUpDays,
        fat_window_days: input.fatWindowDays,
        draw_winners_count: input.drawWinnersCount,
        required_chats: input.requiredChats,
      },
      { onConflict: 'year' },
    ),
    'advent.save_season',
  );
  await audit(user, meta, 'advent.season_saved', String(input.year), { enabled: input.isEnabled, starts_on: input.startsOn, days: input.daysCount, chats: input.requiredChats.length });
}

async function seasonById(id: string): Promise<SeasonRow> {
  const s = unwrapMaybe(await getDb().from('advent_seasons').select(SEASON_COLUMNS).eq('id', id).maybeSingle(), 'advent.season_by_id') as SeasonRow | null;
  if (!s) throw new AppError('not_found', 'Сезон не найден');
  return s;
}

export type DayInput = {
  dayNumber: number;
  title: string | null;
  description: string | null;
  points: number;
  tickets: number;
  badgeId: string | null;
  promoPoolId: string | null;
  isFat: boolean;
};

export async function saveDay(user: SessionUser, seasonId: string, input: DayInput, meta: RequestMeta): Promise<void> {
  requireManager(user);
  const season = await seasonById(seasonId);
  if (input.dayNumber > season.days_count) throw new AppError('validation', `В сезоне ${season.days_count} дней`);
  if (input.promoPoolId) {
    const pool = unwrapMaybe(await getDb().from('advent_promo_pools').select('id').eq('id', input.promoPoolId).eq('season_id', seasonId).maybeSingle(), 'advent.pool');
    if (!pool) throw new AppError('validation', 'Пул промокодов из другого сезона');
  }
  unwrap(
    await getDb().from('advent_days').upsert(
      {
        season_id: seasonId,
        day_number: input.dayNumber,
        title: input.title,
        description: input.description,
        points: input.points,
        tickets: input.tickets,
        badge_id: input.badgeId,
        promo_pool_id: input.promoPoolId,
        is_fat: input.isFat,
        fat_condition: input.isFat ? 'played_match' : 'none',
      },
      { onConflict: 'season_id,day_number' },
    ),
    'advent.save_day',
  );
  await audit(user, meta, 'advent.day_saved', `${season.year}:${input.dayNumber}`, { points: input.points, tickets: input.tickets, fat: input.isFat, promo: !!input.promoPoolId });
}

/** «Заполнить все дни»: создаёт недостающие и задаёт очки и билеты всем дням. Остальное не трогает. */
export async function fillDays(user: SessionUser, seasonId: string, points: number, tickets: number, meta: RequestMeta): Promise<number> {
  requireManager(user);
  const season = await seasonById(seasonId);
  const db = getDb();
  const existing = unwrap(await db.from('advent_days').select('day_number').eq('season_id', seasonId), 'advent.fill_existing') as Array<{ day_number: number }>;
  const have = new Set(existing.map((d) => d.day_number));
  const missing = [];
  for (let n = 1; n <= season.days_count; n += 1) if (!have.has(n)) missing.push({ season_id: seasonId, day_number: n, points, tickets });
  if (missing.length) unwrap(await db.from('advent_days').insert(missing), 'advent.fill_insert');
  unwrap(await db.from('advent_days').update({ points, tickets }).eq('season_id', seasonId), 'advent.fill_update');
  await audit(user, meta, 'advent.days_filled', String(season.year), { points, tickets });
  return season.days_count;
}

export async function createBadge(user: SessionUser, input: { code: string; title: string; emoji: string }, meta: RequestMeta): Promise<void> {
  requireManager(user);
  unwrap(await getDb().from('badges').insert(input), 'advent.badge_create');
  await audit(user, meta, 'advent.badge_created', input.code, { title: input.title });
}

export async function deleteBadge(user: SessionUser, badgeId: string, meta: RequestMeta): Promise<void> {
  requireManager(user);
  const { count, error } = await getDb().from('tg_user_badges').select('badge_id', { count: 'exact', head: true }).eq('badge_id', badgeId);
  if (error) unwrap({ data: null, error }, 'advent.badge_holders');
  if ((count ?? 0) > 0) throw new AppError('conflict', 'Значок уже выдан — удалить нельзя, иначе он пропадёт у людей');
  unwrap(await getDb().from('badges').delete().eq('id', badgeId), 'advent.badge_delete');
  await audit(user, meta, 'advent.badge_deleted', badgeId);
}

export async function createPool(user: SessionUser, seasonId: string, title: string, meta: RequestMeta): Promise<void> {
  requireManager(user);
  await seasonById(seasonId);
  unwrap(await getDb().from('advent_promo_pools').insert({ season_id: seasonId, title }), 'advent.pool_create');
  await audit(user, meta, 'advent.pool_created', seasonId, { title });
}

/** Коды — по одному в строке; дубли в пуле пропускаются. В журнал пишется только количество. */
export async function addCodes(user: SessionUser, poolId: string, codes: string[], meta: RequestMeta): Promise<number> {
  requireManager(user);
  const unique = [...new Set(codes)];
  if (unique.length === 0) throw new AppError('validation', 'Нет кодов');
  const inserted = unwrap(
    await getDb()
      .from('advent_promo_codes')
      .upsert(unique.map((code) => ({ pool_id: poolId, code })), { onConflict: 'pool_id,code', ignoreDuplicates: true })
      .select('id'),
    'advent.codes_add',
  ) as Array<{ id: number }>;
  await audit(user, meta, 'advent.codes_added', poolId, { count: inserted.length });
  return inserted.length;
}

export async function deletePool(user: SessionUser, poolId: string, meta: RequestMeta): Promise<void> {
  requireManager(user);
  const { count } = await getDb().from('advent_promo_codes').select('id', { count: 'exact', head: true }).eq('pool_id', poolId).not('claimed_by', 'is', null);
  if ((count ?? 0) > 0) throw new AppError('conflict', 'Из пула уже выданы коды — удалить нельзя: люди потеряют свои промокоды');
  unwrap(await getDb().from('advent_promo_pools').delete().eq('id', poolId), 'advent.pool_delete');
  await audit(user, meta, 'advent.pool_deleted', poolId);
}

/** Шаг 1 розыгрыша: зафиксировать seed. Публикуется только хэш; сменить seed после этого нельзя. */
export async function commitSeed(user: SessionUser, seasonId: string, meta: RequestMeta): Promise<string> {
  requireManager(user);
  const seed = randomBytes(32).toString('hex');
  const hash = seedHash(seed);
  const rows = unwrap(
    await getDb()
      .from('advent_seasons')
      .update({ draw_seed: seed, draw_seed_hash: hash, draw_committed_at: new Date().toISOString() })
      .eq('id', seasonId)
      .is('draw_seed', null)
      .select('id'),
    'advent.commit_seed',
  ) as Array<{ id: string }>;
  if (rows.length === 0) throw new AppError('conflict', 'Seed уже зафиксирован');
  await audit(user, meta, 'advent.seed_committed', seasonId, { seed_hash: hash });
  return hash;
}

/** Шаг 2: розыгрыш по снимку билетов. Повторно провести нельзя. */
export async function performDraw(user: SessionUser, seasonId: string, meta: RequestMeta): Promise<number> {
  requireManager(user);
  const db = getDb();
  const s = unwrapMaybe(await db.from('advent_seasons').select('id, year, days_count, draw_seed, drawn_at, draw_winners_count').eq('id', seasonId).maybeSingle(), 'advent.draw_season') as {
    id: string;
    year: number;
    days_count: number;
    draw_seed: string | null;
    drawn_at: string | null;
    draw_winners_count: number;
  } | null;
  if (!s) throw new AppError('not_found', 'Сезон не найден');
  if (!s.draw_seed) throw new AppError('validation', 'Сначала зафиксируйте seed (до старта адвента)');
  if (s.drawn_at) throw new AppError('conflict', 'Розыгрыш уже проведён');
  const today = Number(unwrap(await db.rpc('advent_today', { p_season_id: seasonId }), 'advent.draw_today'));
  if (today < s.days_count) throw new AppError('validation', `Розыгрыш — в последний день адвента (день ${s.days_count}), сейчас день ${today}`);
  const totals = unwrap(await db.rpc('advent_ticket_totals', { p_season_id: seasonId }), 'advent.draw_tickets') as Array<{ telegram_user_id: number; tickets: number }>;
  const entries = totals.map((t) => ({ telegramUserId: Number(t.telegram_user_id), tickets: Number(t.tickets) }));
  const result = runDraw(s.draw_seed, entries, s.draw_winners_count);
  const codeToId = new Map(entries.map((e) => [participantCode(s.draw_seed as string, e.telegramUserId), e.telegramUserId]));
  const winnerIds = result.winners.map((w) => codeToId.get(w.code) ?? 0);
  const rows = unwrap(
    await db
      .from('advent_seasons')
      .update({ drawn_at: new Date().toISOString(), draw_result: { ...result, winnerIds } })
      .eq('id', seasonId)
      .is('drawn_at', null)
      .select('id'),
    'advent.draw_save',
  ) as Array<{ id: string }>;
  if (rows.length === 0) throw new AppError('conflict', 'Розыгрыш уже проведён');
  await audit(user, meta, 'advent.draw_performed', seasonId, { participants: result.participants.length, tickets: result.totalTickets, winners: result.winners.map((w) => w.code) });
  return result.winners.length;
}

/** Поздравить победителей в личных сообщениях (через очередь бота). */
export async function notifyWinners(user: SessionUser, seasonId: string, meta: RequestMeta): Promise<number> {
  requireManager(user);
  const s = unwrapMaybe(await getDb().from('advent_seasons').select('title, drawn_at, draw_result').eq('id', seasonId).maybeSingle(), 'advent.notify_season') as {
    title: string;
    drawn_at: string | null;
    draw_result: { winners?: Array<{ place: number; code: string }>; winnerIds?: number[] } | null;
  } | null;
  if (!s?.drawn_at || !s.draw_result) throw new AppError('validation', 'Розыгрыш ещё не проведён');
  const ids = s.draw_result.winnerIds ?? [];
  let sent = 0;
  for (const [i, id] of ids.entries()) {
    if (!id) continue;
    const w = s.draw_result.winners?.[i];
    const res = unwrap(
      await getDb().rpc('enqueue_outbox_job', {
        p_kind: 'send_text',
        p_payload: {
          chat_id: id,
          text: `🎉 <b>${escapeHtml(s.title)}</b>\n\nВы выиграли в новогоднем розыгрыше — ${w?.place ?? i + 1} место! Ваш код участника: <code>${w?.code ?? ''}</code>.\nОрганизатор свяжется с вами, чтобы передать приз.`,
        },
        p_priority: 50,
        p_dedupe_key: `advent-win:${seasonId}:${id}`,
        p_chat_id: id,
        p_recipient_telegram_id: id,
        p_jitter: false,
        p_created_by: user.id,
      }),
      'advent.notify_winner',
    ) as { ok: boolean };
    if (res.ok) sent += 1;
  }
  await audit(user, meta, 'advent.winners_notified', seasonId, { count: sent });
  return sent;
}
