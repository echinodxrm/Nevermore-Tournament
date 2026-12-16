import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { getServerEnv } from '@/config/env.config';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { downloadPrivateFile, uploadPrivateFile } from '@/lib/storage-upload.server';
import { processUploadedImage } from '@/lib/image-processing.server';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { enqueueBotJob, PRIORITY } from '@/features/telegram/telegram-outbox.service';
import { DISPUTE_ERRORS, DISPUTE_WINDOW_MINUTES, disputeWindowEndsAt, escapeHtml } from '@/features/disputes/disputes.helpers';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Жалобы на результаты (K6): капитан в Mini App оспаривает опубликованную игру со скриншотом
 * в течение 30 минут после публикации; судьи разбирают очередь в панели. Решение пишется в
 * журнал действий и видно в истории игры на странице результатов. Пока жалоба открыта,
 * автопост по игре не уходит (ТЗ C).
 */

export type DisputeStatus = 'open' | 'accepted' | 'rejected' | 'withdrawn';

// ---------------------------------------------------------------------
// Mini App (капитан)
// ---------------------------------------------------------------------

export type TmaDisputeGame = {
  matchId: string;
  tournamentTitle: string;
  stageName: string;
  groupName: string;
  gameNumber: number;
  teamName: string;
  publishedAt: string;
  windowEndsAt: string;
  canDispute: boolean;
  blockedReason: string | null;
};

export type TmaDispute = { id: string; tournamentTitle: string; groupName: string; gameNumber: number; teamName: string; reason: string; status: DisputeStatus; resolution: string | null; createdAt: string; resolvedAt: string | null };

async function captainTeams(telegramUserId: number): Promise<string[]> {
  const rows = unwrap(await getDb().from('team_captains').select('team_id').eq('telegram_user_id', telegramUserId).limit(50), 'disputes.captain') as Array<{ team_id: string }>;
  return [...new Set(rows.map((r) => r.team_id))];
}

export async function getTmaDisputes(telegramUserId: number, now = new Date()): Promise<{ games: TmaDisputeGame[]; disputes: TmaDispute[] }> {
  const teamIds = await captainTeams(telegramUserId);
  if (teamIds.length === 0) return { games: [], disputes: [] };
  const db = getDb();
  const slots = unwrap(await db.from('group_slots').select('group_id, team_id, teams(name)').in('team_id', teamIds).limit(200), 'disputes.slots') as unknown as Array<{
    group_id: string;
    team_id: string;
    teams: { name: string } | null;
  }>;
  const teamByGroup = new Map(slots.map((s) => [s.group_id, { id: s.team_id, name: s.teams?.name ?? '—' }]));
  const since = new Date(now.getTime() - 24 * 3600_000).toISOString();
  const [matchesRes, disputesRes] = await Promise.all([
    teamByGroup.size
      ? db
          .from('matches')
          .select('id, group_id, game_number, finalized_at, groups(name), stages(name), tournaments(title)')
          .in('group_id', [...teamByGroup.keys()])
          .not('finalized_revision', 'is', null)
          .gte('finalized_at', since)
          .order('finalized_at', { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [], error: null }),
    db
      .from('disputes')
      .select('id, match_id, team_id, reason, status, resolution, created_at, resolved_at, teams(name), matches(game_number, groups(name), tournaments(title))')
      .in('team_id', teamIds)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);
  const matches = unwrap(matchesRes as never, 'disputes.matches') as unknown as Array<{
    id: string;
    group_id: string;
    game_number: number;
    finalized_at: string;
    groups: { name: string } | null;
    stages: { name: string } | null;
    tournaments: { title: string } | null;
  }>;
  const own = unwrap(disputesRes, 'disputes.own') as unknown as Array<{
    id: string;
    match_id: string;
    team_id: string;
    reason: string;
    status: DisputeStatus;
    resolution: string | null;
    created_at: string;
    resolved_at: string | null;
    teams: { name: string } | null;
    matches: { game_number: number; groups: { name: string } | null; tournaments: { title: string } | null } | null;
  }>;
  const games: TmaDisputeGame[] = matches.map((m) => {
    const team = teamByGroup.get(m.group_id);
    const ends = disputeWindowEndsAt(m.finalized_at);
    const mine = own.filter((d) => d.match_id === m.id && d.team_id === team?.id);
    const open = mine.some((d) => d.status === 'open');
    const closed = new Date(ends).getTime() <= now.getTime();
    return {
      matchId: m.id,
      tournamentTitle: m.tournaments?.title ?? 'Турнир',
      stageName: m.stages?.name ?? '',
      groupName: m.groups?.name ?? '',
      gameNumber: m.game_number,
      teamName: team?.name ?? '—',
      publishedAt: m.finalized_at,
      windowEndsAt: ends,
      canDispute: !closed && !open && mine.length < 3,
      blockedReason: open ? 'Жалоба уже на рассмотрении' : closed ? 'Время на жалобу вышло' : mine.length >= 3 ? 'Лимит жалоб по игре' : null,
    };
  });
  return {
    games,
    disputes: own.map((d) => ({
      id: d.id,
      tournamentTitle: d.matches?.tournaments?.title ?? 'Турнир',
      groupName: d.matches?.groups?.name ?? '',
      gameNumber: d.matches?.game_number ?? 0,
      teamName: d.teams?.name ?? '—',
      reason: d.reason,
      status: d.status,
      resolution: d.resolution,
      createdAt: d.created_at,
      resolvedAt: d.resolved_at,
    })),
  };
}

/** Подать жалобу из Mini App. Скриншот необязателен, но сильно ускоряет разбор. */
export async function fileDispute(telegramUserId: number, input: { matchId: string; reason: string; file: File | null }): Promise<string> {
  // Скриншот проверяется до записи жалобы: битый файл не должен оставлять «пустую» жалобу
  const image = input.file ? await processUploadedImage(input.file, 'results_screenshot') : null;
  const res = unwrap(
    await getDb().rpc('file_dispute', { p_match_id: input.matchId, p_telegram_user_id: telegramUserId, p_reason: input.reason, p_window_minutes: DISPUTE_WINDOW_MINUTES }),
    'disputes.file',
  ) as { ok: boolean; id?: string; tournament_id?: string; error?: string };
  if (!res.ok || !res.id || !res.tournament_id) throw new AppError('validation', DISPUTE_ERRORS[res.error ?? ''] ?? 'Не удалось подать жалобу');
  if (image) {
    const path = `disputes/${res.id}.webp`;
    try {
      await uploadPrivateFile(PRIVATE_BUCKET, path, image.buffer, 'image/webp');
      await getDb().from('disputes').update({ screenshot_path: path }).eq('id', res.id);
    } catch (error) {
      logger.warn('disputes.screenshot_failed', { error });
    }
  }
  await notifyStaff(res.tournament_id, res.id);
  return res.id;
}

/** Судьям и организатору турнира с привязанным Telegram — сообщение о новой жалобе. */
async function notifyStaff(tournamentId: string, disputeId: string): Promise<void> {
  try {
    const db = getDb();
    const [t, staff, d] = await Promise.all([
      db.from('tournaments').select('owner_id, title').eq('id', tournamentId).single(),
      db.from('tournament_staff').select('user_id, role, permissions').eq('tournament_id', tournamentId),
      db.from('disputes').select('reason, teams(name), matches(game_number, groups(name))').eq('id', disputeId).single(),
    ]);
    const tour = unwrap(t, 'disputes.notify_t') as { owner_id: string; title: string };
    const staffRows = unwrap(staff, 'disputes.notify_staff') as Array<{ user_id: string; role: string; permissions: string[] }>;
    const dispute = unwrap(d, 'disputes.notify_d') as unknown as { reason: string; teams: { name: string } | null; matches: { game_number: number; groups: { name: string } | null } | null };
    const userIds = [tour.owner_id, ...staffRows.filter((s) => s.role === 'judge' || s.permissions.includes('disputes.review')).map((s) => s.user_id)];
    const links = unwrap(await db.from('tg_organizers').select('telegram_user_id').in('user_id', [...new Set(userIds)]), 'disputes.notify_tg') as Array<{ telegram_user_id: number }>;
    const base = getServerEnv().APP_BASE_URL;
    const url = base.startsWith('https://') ? `${base}/panel/tournaments/${tournamentId}/disputes` : null;
    const text = [
      `⚖️ <b>Жалоба на результат</b> — ${escapeHtml(tour.title)}`,
      `${escapeHtml(dispute.matches?.groups?.name ?? '')}, игра ${dispute.matches?.game_number ?? '?'} · ${escapeHtml(dispute.teams?.name ?? '')}`,
      '',
      escapeHtml(dispute.reason.slice(0, 600)),
    ].join('\n');
    for (const l of links) {
      await enqueueBotJob({
        kind: 'send_text',
        payload: { chat_id: Number(l.telegram_user_id), text, ...(url ? { keyboard: [[{ text: 'Открыть жалобы', url }]] } : {}) },
        priority: PRIORITY.normal,
        chatId: l.telegram_user_id,
        recipient: l.telegram_user_id,
        tournamentId,
        createdBy: null,
        dedupeKey: `dispute:${disputeId}:${l.telegram_user_id}`,
        expiresAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
      });
    }
  } catch (error) {
    logger.warn('disputes.notify_failed', { tournamentId, error });
  }
}

// ---------------------------------------------------------------------
// Панель (судьи)
// ---------------------------------------------------------------------

export type PanelDispute = {
  id: string;
  matchId: string;
  groupId: string;
  groupName: string;
  stageName: string;
  gameNumber: number;
  teamName: string;
  teamTag: string;
  reason: string;
  hasScreenshot: boolean;
  status: DisputeStatus;
  resolution: string | null;
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

type DisputeRow = {
  id: string;
  match_id: string;
  reason: string;
  screenshot_path: string | null;
  status: DisputeStatus;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  teams: { name: string; tag: string } | null;
  matches: { game_number: number; group_id: string; groups: { name: string } | null; stages: { name: string } | null } | null;
  app_users: { username: string } | null;
};

const PANEL_COLUMNS =
  'id, match_id, reason, screenshot_path, status, resolution, created_at, resolved_at, teams(name, tag), matches(game_number, group_id, groups(name), stages(name)), app_users(username)';

function toPanel(r: DisputeRow): PanelDispute {
  return {
    id: r.id,
    matchId: r.match_id,
    groupId: r.matches?.group_id ?? '',
    groupName: r.matches?.groups?.name ?? '',
    stageName: r.matches?.stages?.name ?? '',
    gameNumber: r.matches?.game_number ?? 0,
    teamName: r.teams?.name ?? '—',
    teamTag: r.teams?.tag ?? '?',
    reason: r.reason,
    hasScreenshot: !!r.screenshot_path,
    status: r.status,
    resolution: r.resolution,
    resolvedBy: r.app_users?.username ?? null,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
  };
}

export async function listTournamentDisputes(user: SessionUser, tournamentId: string): Promise<PanelDispute[]> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const rows = unwrap(
    await getDb().from('disputes').select(PANEL_COLUMNS).eq('tournament_id', tournamentId).order('created_at', { ascending: false }).limit(200),
    'disputes.list',
  ) as unknown as DisputeRow[];
  // Открытые — первыми, старые выше: очередь разбирается по порядку
  const list = rows.map(toPanel);
  return [...list.filter((d) => d.status === 'open').reverse(), ...list.filter((d) => d.status !== 'open')];
}

/** Жалобы по играм группы — для истории на странице результатов. */
export async function listGroupDisputes(user: SessionUser, tournamentId: string, groupId: string): Promise<PanelDispute[]> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const matches = unwrap(await getDb().from('matches').select('id').eq('group_id', groupId).eq('tournament_id', tournamentId), 'disputes.group_matches') as Array<{ id: string }>;
  if (matches.length === 0) return [];
  const rows = unwrap(
    await getDb().from('disputes').select(PANEL_COLUMNS).in('match_id', matches.map((m) => m.id)).order('created_at', { ascending: true }).limit(200),
    'disputes.group',
  ) as unknown as DisputeRow[];
  return rows.map(toPanel);
}

export async function countOpenDisputes(tournamentIds: string[]): Promise<number> {
  if (tournamentIds.length === 0) return 0;
  const { count } = await getDb().from('disputes').select('id', { count: 'exact', head: true }).in('tournament_id', tournamentIds).eq('status', 'open');
  return count ?? 0;
}

export async function hasOpenDispute(matchId: string): Promise<boolean> {
  const { count } = await getDb().from('disputes').select('id', { count: 'exact', head: true }).eq('match_id', matchId).eq('status', 'open');
  return (count ?? 0) > 0;
}

export async function resolveDispute(
  user: SessionUser,
  tournamentId: string,
  disputeId: string,
  input: { decision: 'accepted' | 'rejected'; resolution: string },
  meta: RequestMeta,
): Promise<{ matchId: string; groupId: string }> {
  await requireTournamentAccess(user, tournamentId, 'disputes.review');
  const before = unwrapMaybe(
    await getDb().from('disputes').select('id, status, filed_by, match_id, reason, teams(name), matches(game_number, group_id, groups(name))').eq('id', disputeId).eq('tournament_id', tournamentId).maybeSingle(),
    'disputes.load',
  ) as unknown as { id: string; status: DisputeStatus; filed_by: number; match_id: string; teams: { name: string } | null; matches: { game_number: number; group_id: string; groups: { name: string } | null } | null } | null;
  if (!before) throw new AppError('not_found', 'Жалоба не найдена');
  if (before.status !== 'open') throw new AppError('conflict', 'Жалоба уже рассмотрена');
  const updated = unwrap(
    await getDb()
      .from('disputes')
      .update({ status: input.decision, resolution: input.resolution, resolved_by: user.id, resolved_at: new Date().toISOString() })
      .eq('id', disputeId)
      .eq('status', 'open')
      .select('id'),
    'disputes.resolve',
  ) as Array<{ id: string }>;
  if (updated.length === 0) throw new AppError('conflict', 'Жалоба уже рассмотрена');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: input.decision === 'accepted' ? 'dispute.accepted' : 'dispute.rejected',
    objectType: 'match',
    objectId: before.match_id,
    tournamentId,
    after: { dispute: disputeId, team: before.teams?.name, resolution: input.resolution },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  // Капитану — решение в личку
  try {
    const t = unwrap(await getDb().from('tournaments').select('title').eq('id', tournamentId).single(), 'disputes.title') as { title: string };
    const text = [
      input.decision === 'accepted' ? '✅ <b>Жалоба принята</b>' : '❌ <b>Жалоба отклонена</b>',
      `${escapeHtml(t.title)} · ${escapeHtml(before.matches?.groups?.name ?? '')}, игра ${before.matches?.game_number ?? '?'} · ${escapeHtml(before.teams?.name ?? '')}`,
      '',
      escapeHtml(input.resolution),
    ].join('\n');
    await enqueueBotJob({
      kind: 'send_text',
      payload: { chat_id: Number(before.filed_by), text },
      priority: PRIORITY.normal,
      chatId: before.filed_by,
      recipient: before.filed_by,
      tournamentId,
      createdBy: user.id,
      dedupeKey: `dispute-done:${disputeId}`,
      expiresAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
    });
  } catch (error) {
    logger.warn('disputes.notify_captain_failed', { error });
  }
  return { matchId: before.match_id, groupId: before.matches?.group_id ?? '' };
}

export async function getDisputeScreenshot(user: SessionUser, tournamentId: string, disputeId: string): Promise<Buffer> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const row = unwrapMaybe(await getDb().from('disputes').select('screenshot_path').eq('id', disputeId).eq('tournament_id', tournamentId).maybeSingle(), 'disputes.shot') as {
    screenshot_path: string | null;
  } | null;
  if (!row?.screenshot_path) throw new AppError('not_found', 'Скриншота нет');
  return downloadPrivateFile(PRIVATE_BUCKET, row.screenshot_path);
}
