import 'server-only';
import { cache } from 'react';
import { getDb, unwrap } from '@/lib/database.client';
import { logger } from '@/lib/app-logger.logger';
import { checkMembership } from '@/lib/telegram-membership.server';
import { participantCode } from '@/features/advent/advent-draw.calculator';
import { OPEN_ERRORS, parseAdventState, type AdventState, type OpenResult } from '@/features/advent/advent.types';
import type { Viewer } from '@/features/viewer/viewer-auth.service';

/** Адвент для зрителя на сайте. Логика открытия — в RPC advent_open_day (та же, что у бота). */

export const getAdventState = cache(async (viewer: Viewer | null): Promise<AdventState | null> => {
  const raw = unwrap(await getDb().rpc('advent_state', { p_telegram_user_id: viewer?.telegramUserId ?? 0 }), 'advent.state');
  return parseAdventState(raw);
});

/** Плавающая иконка: только факт «адвент идёт» и номер дня, без лишних запросов. */
export const getAdventFab = cache(async (): Promise<{ today: number; daysCount: number; title: string } | null> => {
  try {
    const { data, error } = await getDb().rpc('advent_current_season');
    if (error || !data) return null;
    const season = await getDb().from('advent_seasons').select('title, days_count').eq('id', data as string).maybeSingle();
    const today = await getDb().rpc('advent_today', { p_season_id: data });
    if (!season.data || today.error) return null;
    const s = season.data as { title: string; days_count: number };
    return { today: Number(today.data), daysCount: s.days_count, title: s.title };
  } catch (error) {
    logger.warn('advent.fab_failed', { error });
    return null;
  }
});

export async function openAdventDay(viewer: Viewer, day: number): Promise<OpenResult> {
  const state = await getAdventState(viewer);
  if (!state) return { ok: false, error: 'no_season', message: OPEN_ERRORS.no_season ?? '' };
  let subscribed = true;
  if (state.requiredChats.length > 0) {
    const checks = await Promise.all(state.requiredChats.map((c) => checkMembership(c.chat_id, viewer.telegramUserId)));
    if (checks.some((c) => c.error)) {
      return { ok: false, error: 'check_unavailable', message: OPEN_ERRORS.check_unavailable ?? '' };
    }
    subscribed = checks.every((c) => c.member);
    if (!subscribed) {
      const missing = state.requiredChats.filter((c) => !checks.find((x) => x.chatId === c.chat_id)?.member);
      return { ok: false, error: 'not_subscribed', message: OPEN_ERRORS.not_subscribed ?? '', chats: missing };
    }
  }
  const raw = unwrap(
    await getDb().rpc('advent_open_day', { p_telegram_user_id: viewer.telegramUserId, p_day: day, p_channel: 'site', p_subscribed: subscribed }),
    'advent.open',
  ) as Record<string, unknown>;
  if (raw.ok !== true) {
    const error = String(raw.error ?? 'invalid_input');
    return { ok: false, error, message: OPEN_ERRORS[error] ?? OPEN_ERRORS.invalid_input ?? '' };
  }
  const badge = raw.badge as { title: string; emoji: string } | null;
  return {
    ok: true,
    day: Number(raw.day),
    title: (raw.title as string | null) ?? null,
    description: (raw.description as string | null) ?? null,
    points: Number(raw.points ?? 0),
    tickets: Number(raw.tickets ?? 0),
    badge: badge ?? null,
    promoCode: (raw.promo_code as string | null) ?? null,
    promoMissing: raw.promo_missing === true,
  };
}

export async function setAdventNotify(viewer: Viewer, notify: boolean): Promise<void> {
  unwrap(await getDb().rpc('advent_set_notify', { p_telegram_user_id: viewer.telegramUserId, p_notify: notify }), 'advent.notify');
}

/** Публичная часть розыгрыша: seed, хэш, коды участников и победителей. Telegram ID не отдаются. */
export type PublicDraw = {
  seedHash: string | null;
  seed: string | null;
  drawnAt: string | null;
  totalTickets: number;
  participantsCount: number;
  winners: Array<{ place: number; code: string; tickets: number }>;
  myCode: string | null;
};

export async function getPublicDraw(seasonId: string, viewer: Viewer | null): Promise<PublicDraw> {
  const row = unwrap(
    await getDb().from('advent_seasons').select('draw_seed, draw_seed_hash, drawn_at, draw_result').eq('id', seasonId).single(),
    'advent.draw_public',
  ) as { draw_seed: string | null; draw_seed_hash: string | null; drawn_at: string | null; draw_result: Record<string, unknown> | null };
  const drawn = row.drawn_at !== null && row.draw_result !== null;
  const result = (row.draw_result ?? {}) as { totalTickets?: number; participants?: unknown[]; winners?: Array<{ place: number; code: string; tickets: number }> };
  return {
    seedHash: row.draw_seed_hash,
    // seed раскрывается только после розыгрыша, иначе исход можно было бы посчитать заранее
    seed: drawn ? row.draw_seed : null,
    drawnAt: row.drawn_at,
    totalTickets: drawn ? Number(result.totalTickets ?? 0) : 0,
    participantsCount: drawn ? (result.participants?.length ?? 0) : 0,
    winners: drawn ? (result.winners ?? []).map((w) => ({ place: w.place, code: w.code, tickets: w.tickets })) : [],
    myCode: drawn && viewer && row.draw_seed ? participantCode(row.draw_seed, viewer.telegramUserId) : null,
  };
}
