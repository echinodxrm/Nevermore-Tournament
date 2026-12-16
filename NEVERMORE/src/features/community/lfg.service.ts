import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { cachedPublic, clearPublicCache } from '@/lib/public-cache.server';
import { writeAudit } from '@/features/audit/audit.service';
import { can } from '@/features/roles/permissions.policy';
import { toActor } from '@/features/auth/auth.guards';
import { enqueuePlatformDm } from '@/features/telegram/telegram-outbox.service';
import { LFG_ERRORS, type LfgCreateInput } from '@/features/community/lfg.schemas';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Комьюнити (H): объявления живут 14 дней, контакты не публикуются — при отклике бот
 * присылает автору ник откликнувшегося (тот согласился, нажав «Откликнуться»).
 * Три жалобы скрывают объявление до проверки владельцем площадки.
 */

export type LfgPost = {
  id: string;
  kind: 'player' | 'team';
  title: string;
  body: string;
  roles: string[];
  teamName: string | null;
  playersNeeded: number | null;
  device: string | null;
  language: string;
  createdAt: string;
  expiresAt: string;
  responses: number;
};

type PostRow = {
  id: string;
  kind: 'player' | 'team';
  title: string;
  body: string;
  roles: string[];
  team_name: string | null;
  players_needed: number | null;
  device: string | null;
  language: string;
  status: string;
  reports_count: number;
  author_telegram: number;
  created_at: string;
  expires_at: string;
  lfg_responses: Array<{ count: number }> | null;
};

const COLUMNS = 'id, kind, title, body, roles, team_name, players_needed, device, language, status, reports_count, author_telegram, created_at, expires_at, lfg_responses(count)';

function toPost(r: PostRow): LfgPost {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    roles: r.roles,
    teamName: r.team_name,
    playersNeeded: r.players_needed,
    device: r.device,
    language: r.language,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    responses: r.lfg_responses?.[0]?.count ?? 0,
  };
}

export type LfgFilter = { kind: 'player' | 'team' | null; role: string | null };

async function loadActive(filter: LfgFilter, limit: number): Promise<PostRow[]> {
  let q = getDb().from('lfg_posts').select(COLUMNS).eq('status', 'active').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(limit);
  if (filter.kind) q = q.eq('kind', filter.kind);
  if (filter.role) q = q.contains('roles', [filter.role]);
  return unwrap(await q, 'lfg.list') as unknown as PostRow[];
}

/** Публичная лента сайта: без автора и контактов. */
export async function listPublicLfg(filter: LfgFilter, limit = 60): Promise<LfgPost[]> {
  return cachedPublic(`lfg:${filter.kind ?? ''}:${filter.role ?? ''}:${limit}`, async () => (await loadActive(filter, limit)).map(toPost));
}

export type TmaLfgPost = LfgPost & { mine: boolean; responded: boolean };
export type MyLfgPost = LfgPost & { status: string; responsesList: Array<{ name: string; username: string | null; message: string; createdAt: string }> };

export async function listLfgForTma(telegramUserId: number, filter: LfgFilter): Promise<{ posts: TmaLfgPost[]; mine: MyLfgPost[] }> {
  const db = getDb();
  const [rows, mineRows, responded] = await Promise.all([
    loadActive(filter, 80),
    db.from('lfg_posts').select(COLUMNS).eq('author_telegram', telegramUserId).neq('status', 'hidden').order('created_at', { ascending: false }).limit(10),
    db.from('lfg_responses').select('post_id').eq('responder_telegram', telegramUserId).limit(500),
  ]);
  const respondedSet = new Set((unwrap(responded, 'lfg.responded') as Array<{ post_id: string }>).map((r) => r.post_id));
  const mine = unwrap(mineRows, 'lfg.mine') as unknown as PostRow[];
  const responses = mine.length
    ? (unwrap(
        await db
          .from('lfg_responses')
          .select('post_id, message, created_at, tg_users(first_name, last_username)')
          .in('post_id', mine.map((m) => m.id))
          .order('created_at', { ascending: false })
          .limit(200),
        'lfg.responses',
      ) as unknown as Array<{ post_id: string; message: string; created_at: string; tg_users: { first_name: string | null; last_username: string | null } | null }>)
    : [];
  return {
    posts: rows.map((r) => ({ ...toPost(r), mine: r.author_telegram === telegramUserId, responded: respondedSet.has(r.id) })),
    mine: mine.map((r) => ({
      ...toPost(r),
      status: new Date(r.expires_at).getTime() <= Date.now() && r.status === 'active' ? 'closed' : r.status,
      responsesList: responses
        .filter((x) => x.post_id === r.id)
        .map((x) => ({ name: x.tg_users?.first_name ?? 'Игрок', username: x.tg_users?.last_username ?? null, message: x.message, createdAt: x.created_at })),
    })),
  };
}

function rpcError(res: { ok: boolean; error?: string }): never {
  throw new AppError('validation', LFG_ERRORS[res.error ?? ''] ?? 'Не получилось — попробуйте ещё раз');
}

export async function createLfg(telegramUserId: number, input: LfgCreateInput): Promise<string> {
  const res = unwrap(
    await getDb().rpc('lfg_create', {
      p_author: telegramUserId,
      p_kind: input.kind,
      p_title: input.title,
      p_body: input.body,
      p_roles: input.roles,
      p_team_name: input.teamName,
      p_players_needed: input.playersNeeded,
      p_device: input.device,
      p_language: input.language,
    }),
    'lfg.create',
  ) as { ok: boolean; id?: string; error?: string };
  if (!res.ok || !res.id) rpcError(res);
  clearPublicCache();
  return res.id;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function respondLfg(telegramUserId: number, input: { postId: string; message: string }): Promise<void> {
  const res = unwrap(await getDb().rpc('lfg_respond', { p_post_id: input.postId, p_responder: telegramUserId, p_message: input.message }), 'lfg.respond') as {
    ok: boolean;
    author?: number;
    title?: string;
    error?: string;
  };
  if (!res.ok || !res.author) rpcError(res);
  const me = unwrapMaybe(await getDb().from('tg_users').select('first_name, last_username').eq('telegram_user_id', telegramUserId).maybeSingle(), 'lfg.me') as {
    first_name: string | null;
    last_username: string | null;
  } | null;
  // Без @ника — ссылка на профиль по ID: откликнувшийся сам согласился, что автор ему напишет
  const who = me?.last_username ? `@${me.last_username}` : `<a href="tg://user?id=${telegramUserId}">${escapeHtml(me?.first_name ?? 'Игрок')}</a>`;
  const text = [
    `🤝 <b>Отклик на объявление</b> «${escapeHtml(res.title ?? '')}»`,
    `От: ${who}${me?.first_name && me.last_username ? ` (${escapeHtml(me.first_name)})` : ''}`,
    ...(input.message ? ['', escapeHtml(input.message)] : []),
    '',
    'Напишите человеку в личку. Закрыть объявление — в приложении, раздел «Поиск».',
  ].join('\n');
  await enqueuePlatformDm({ telegramUserId: res.author, text, dedupeKey: `lfg:${input.postId}:${telegramUserId}` });
  clearPublicCache();
}

export async function reportLfg(telegramUserId: number, input: { postId: string; reason: string; comment: string | null }): Promise<void> {
  const res = unwrap(
    await getDb().rpc('lfg_report', { p_post_id: input.postId, p_reporter: telegramUserId, p_reason: input.reason, p_comment: input.comment }),
    'lfg.report',
  ) as { ok: boolean; error?: string };
  if (!res.ok) rpcError(res);
  clearPublicCache();
}

export async function closeOwnLfg(telegramUserId: number, postId: string): Promise<void> {
  const rows = unwrap(
    await getDb().from('lfg_posts').update({ status: 'closed' }).eq('id', postId).eq('author_telegram', telegramUserId).eq('status', 'active').select('id'),
    'lfg.close',
  ) as Array<{ id: string }>;
  if (rows.length === 0) throw new AppError('not_found', 'Объявление уже закрыто');
  clearPublicCache();
}

// ---------------------------------------------------------------------
// Модерация (владелец площадки)
// ---------------------------------------------------------------------

export type ModerationPost = LfgPost & { status: string; reports: number; authorUsername: string | null; reasons: string[] };

export async function listModeration(user: SessionUser): Promise<ModerationPost[]> {
  if (!can(toActor(user), 'community.moderate')) throw new AppError('forbidden');
  const rows = unwrap(
    await getDb().from('lfg_posts').select(`${COLUMNS}, tg_users(last_username), lfg_reports(reason)`).or('status.eq.hidden,reports_count.gt.0').order('reports_count', { ascending: false }).limit(100),
    'lfg.moderation',
  ) as unknown as Array<PostRow & { tg_users: { last_username: string | null } | null; lfg_reports: Array<{ reason: string }> | null }>;
  return rows.map((r) => ({ ...toPost(r), status: r.status, reports: r.reports_count, authorUsername: r.tg_users?.last_username ?? null, reasons: (r.lfg_reports ?? []).map((x) => x.reason) }));
}

export async function moderateLfg(user: SessionUser, postId: string, action: 'hide' | 'restore' | 'delete', meta: RequestMeta): Promise<void> {
  if (!can(toActor(user), 'community.moderate')) throw new AppError('forbidden');
  const db = getDb();
  if (action === 'delete') unwrap(await db.from('lfg_posts').delete().eq('id', postId), 'lfg.mod_delete');
  else {
    unwrap(await db.from('lfg_posts').update(action === 'hide' ? { status: 'hidden' } : { status: 'active', reports_count: 0 }).eq('id', postId), 'lfg.mod_status');
    if (action === 'restore') unwrap(await db.from('lfg_reports').delete().eq('post_id', postId), 'lfg.mod_reports');
  }
  clearPublicCache();
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: `community.${action}`, objectType: 'lfg_post', objectId: postId, ip: meta.ip, userAgent: meta.userAgent });
}
