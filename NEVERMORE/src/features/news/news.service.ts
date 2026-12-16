import 'server-only';
import { cachedPublic } from '@/lib/public-cache.server';
import { getServerEnv } from '@/config/env.config';
import { postNewsToDiscord } from '@/features/discord/discord.service';
import { getDb, unwrap, unwrapMaybe, type DbError } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { processUploadedImage } from '@/lib/image-processing.server';
import { removePublicImage, uploadPublicImage } from '@/lib/storage-upload.server';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { uniqueSlug } from '@/lib/slug.helpers';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Новости. Владелец пишет общие новости площадки и закрепляет; организатор — новости своих турниров
 * (право «правка турнира»). Публично виден только опубликованный пост, а пост турнира — только
 * если турнир опубликован и виден (тот же критерий, что у публичных DTO).
 */

export type NewsStatus = 'draft' | 'published';

export type PanelNews = {
  id: string;
  slug: string;
  title: string;
  lead: string;
  body: string;
  coverUrl: string | null;
  tournamentId: string | null;
  tournamentTitle: string | null;
  status: NewsStatus;
  pinned: boolean;
  publishedAt: string | null;
  updatedAt: string;
  authorName: string | null;
};

export type PublicNews = {
  slug: string;
  title: string;
  lead: string;
  body: string;
  coverUrl: string | null;
  pinned: boolean;
  publishedAt: string;
  tournament: { slug: string; title: string } | null;
};

type Row = {
  id: string;
  slug: string;
  title: string;
  lead: string;
  body: string;
  cover_path: string | null;
  tournament_id: string | null;
  author_id: string | null;
  status: NewsStatus;
  pinned: boolean;
  published_at: string | null;
  updated_at: string;
  tournaments: { slug: string; title: string; publish_status: string; is_visible: boolean } | null;
  app_users: { username: string; display_name: string | null } | null;
};

const COLUMNS =
  'id, slug, title, lead, body, cover_path, tournament_id, author_id, status, pinned, published_at, updated_at, tournaments(slug, title, publish_status, is_visible), app_users!news_posts_author_id_fkey(username, display_name)';
// Новости конкретного турнира: inner-связь, чтобы фильтр по slug турнира отбрасывал чужие посты
const INNER_COLUMNS =
  'id, slug, title, lead, body, cover_path, tournament_id, author_id, status, pinned, published_at, updated_at, tournaments!inner(slug, title, publish_status, is_visible), app_users!news_posts_author_id_fkey(username, display_name)';

function toPanel(r: Row): PanelNews {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    lead: r.lead,
    body: r.body,
    coverUrl: publicStorageUrl(r.cover_path),
    tournamentId: r.tournament_id,
    tournamentTitle: r.tournaments?.title ?? null,
    status: r.status,
    pinned: r.pinned,
    publishedAt: r.published_at,
    updatedAt: r.updated_at,
    authorName: r.app_users?.display_name ?? r.app_users?.username ?? null,
  };
}

function publiclyVisible(r: Row): boolean {
  if (r.status !== 'published' || !r.published_at) return false;
  if (!r.tournament_id) return true;
  return r.tournaments?.publish_status === 'published' && r.tournaments.is_visible === true;
}

function toPublic(r: Row): PublicNews {
  return {
    slug: r.slug,
    title: r.title,
    lead: r.lead,
    body: r.body,
    coverUrl: publicStorageUrl(r.cover_path),
    pinned: r.pinned,
    publishedAt: r.published_at as string,
    tournament: r.tournament_id && r.tournaments ? { slug: r.tournaments.slug, title: r.tournaments.title } : null,
  };
}

/* ------------------------------ Публичное ------------------------------ */

export async function listPublicNews(options: { limit?: number; tournamentSlug?: string } = {}): Promise<PublicNews[]> {
  return cachedPublic(`news:${options.limit ?? ''}:${options.tournamentSlug ?? ''}`, () => loadPublicNews(options));
}

async function loadPublicNews(options: { limit?: number; tournamentSlug?: string }): Promise<PublicNews[]> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 60);
  const res = options.tournamentSlug
    ? await getDb()
        .from('news_posts')
        .select(INNER_COLUMNS)
        .eq('status', 'published')
        .eq('tournaments.slug', options.tournamentSlug)
        .order('published_at', { ascending: false })
        .limit(limit)
    : await getDb()
        .from('news_posts')
        .select(COLUMNS)
        .eq('status', 'published')
        .order('pinned', { ascending: false })
        .order('published_at', { ascending: false })
        .limit(limit * 2);
  const rows = unwrap(res as unknown as { data: Row[] | null; error: DbError | null }, 'news.public_list');
  return rows.filter(publiclyVisible).slice(0, limit).map(toPublic);
}

export async function getPublicNews(slug: string): Promise<PublicNews | null> {
  return cachedPublic(`news-item:${slug}`, () => loadPublicNewsItem(slug));
}

async function loadPublicNewsItem(slug: string): Promise<PublicNews | null> {
  if (!/^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$/.test(slug)) return null;
  const row = unwrapMaybe(await getDb().from('news_posts').select(COLUMNS).eq('slug', slug).maybeSingle(), 'news.public_get') as unknown as Row | null;
  return row && publiclyVisible(row) ? toPublic(row) : null;
}

/* ------------------------------- Панель -------------------------------- */

function requireNewsUser(user: SessionUser): void {
  if (!can(toActor(user), 'news.manage')) throw new AppError('forbidden');
}

/** Свои посты; владельцу площадки — все. */
export async function listPanelNews(user: SessionUser): Promise<PanelNews[]> {
  requireNewsUser(user);
  let q = getDb().from('news_posts').select(COLUMNS).order('updated_at', { ascending: false }).limit(200);
  if (!can(toActor(user), 'news.platform')) q = q.eq('author_id', user.id);
  return (unwrap(await q, 'news.panel_list') as unknown as Row[]).map(toPanel);
}

async function loadOwn(user: SessionUser, id: string): Promise<Row> {
  requireNewsUser(user);
  const row = unwrapMaybe(await getDb().from('news_posts').select(COLUMNS).eq('id', id).maybeSingle(), 'news.load') as unknown as Row | null;
  // Чужой пост — тот же ответ, что и несуществующий (IDOR)
  if (!row || (row.author_id !== user.id && !can(toActor(user), 'news.platform'))) throw new AppError('not_found', 'Новость не найдена');
  return row;
}

export async function getPanelNews(user: SessionUser, id: string): Promise<PanelNews> {
  return toPanel(await loadOwn(user, id));
}

/** Без турнира — только общие новости площадки (владелец); с турниром — нужно право правки турнира. */
async function checkTournamentLink(user: SessionUser, tournamentId: string | null): Promise<void> {
  if (tournamentId) await requireTournamentAccess(user, tournamentId, 'tournament.edit');
  else if (!can(toActor(user), 'news.platform')) throw new AppError('validation', 'Выберите турнир: общие новости площадки публикует владелец', { tournamentId: 'Выберите турнир' });
}

export type NewsFields = { title: string; lead: string; body: string; tournamentId: string | null };

async function audit(user: SessionUser, meta: RequestMeta, action: string, id: string, tournamentId: string | null, after?: Record<string, unknown>) {
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action, objectType: 'news', objectId: id, tournamentId, after, ip: meta.ip, userAgent: meta.userAgent });
}

export async function createNews(user: SessionUser, fields: NewsFields, meta: RequestMeta): Promise<string> {
  requireNewsUser(user);
  await checkTournamentLink(user, fields.tournamentId);
  const created = unwrap(
    await getDb()
      .from('news_posts')
      .insert({ slug: uniqueSlug(fields.title, 'news'), title: fields.title, lead: fields.lead, body: fields.body, tournament_id: fields.tournamentId, author_id: user.id })
      .select('id')
      .single(),
    'news.create',
  ) as { id: string };
  await audit(user, meta, 'news.created', created.id, fields.tournamentId, { title: fields.title });
  return created.id;
}

export async function updateNews(user: SessionUser, id: string, fields: NewsFields, meta: RequestMeta): Promise<void> {
  const before = await loadOwn(user, id);
  if (fields.tournamentId !== before.tournament_id) await checkTournamentLink(user, fields.tournamentId);
  unwrap(
    await getDb().from('news_posts').update({ title: fields.title, lead: fields.lead, body: fields.body, tournament_id: fields.tournamentId }).eq('id', id),
    'news.update',
  );
  await audit(user, meta, 'news.updated', id, fields.tournamentId, { title: fields.title });
}

export async function setNewsPublished(user: SessionUser, id: string, publish: boolean, meta: RequestMeta): Promise<void> {
  const before = await loadOwn(user, id);
  if (publish && before.title.trim().length < 3) throw new AppError('validation', 'Заполните заголовок');
  unwrap(
    await getDb()
      .from('news_posts')
      .update(publish ? { status: 'published', published_at: before.published_at ?? new Date().toISOString() } : { status: 'draft' })
      .eq('id', id),
    'news.publish',
  );
  await audit(user, meta, publish ? 'news.published' : 'news.unpublished', id, before.tournament_id);
  // Первая публикация новости турнира — в Discord турнира (если подключён)
  if (publish && !before.published_at && before.tournament_id) {
    const base = getServerEnv().APP_BASE_URL;
    await postNewsToDiscord(before.tournament_id, before.title, before.lead ?? '', base.startsWith('https://') ? `${base}/news/${before.slug}` : null);
  }
}

export async function setNewsPinned(user: SessionUser, id: string, pinned: boolean, meta: RequestMeta): Promise<void> {
  if (!can(toActor(user), 'news.platform')) throw new AppError('forbidden', 'Закреплять новости может владелец площадки');
  const before = await loadOwn(user, id);
  unwrap(await getDb().from('news_posts').update({ pinned }).eq('id', id), 'news.pin');
  await audit(user, meta, pinned ? 'news.pinned' : 'news.unpinned', id, before.tournament_id);
}

export async function setNewsCover(user: SessionUser, id: string, file: File, meta: RequestMeta): Promise<void> {
  const before = await loadOwn(user, id);
  const image = await processUploadedImage(file, 'tournament_banner');
  const path = await uploadPublicImage('news', image);
  const { error } = await getDb().from('news_posts').update({ cover_path: path }).eq('id', id);
  if (error) {
    await removePublicImage(path);
    unwrap({ data: null, error }, 'news.cover');
  }
  await removePublicImage(before.cover_path);
  await audit(user, meta, 'news.cover_set', id, before.tournament_id);
}

export async function deleteNews(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  const before = await loadOwn(user, id);
  unwrap(await getDb().from('news_posts').delete().eq('id', id), 'news.delete');
  await removePublicImage(before.cover_path);
  await audit(user, meta, 'news.deleted', id, before.tournament_id, { title: before.title });
}
