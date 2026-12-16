import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { processUploadedImage } from '@/lib/image-processing.server';
import { removePublicImage, uploadPublicImage } from '@/lib/storage-upload.server';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Библиотека шапок турниров. Загруженный файл хранится, пока его не удалит владелец платформы:
 * замена или снятие шапки у турнира файл не стирает, его можно снова выбрать в другом турнире.
 * Организатор видит свои загрузки (и шапки владельца своего турнира при выборе), владелец — все.
 */
export const MAX_HEADERS_PER_USER = 200;

export type MediaHeader = {
  id: string;
  url: string;
  path: string;
  label: string | null;
  width: number | null;
  height: number | null;
  bytes: number | null;
  createdAt: string;
  uploadedBy: string | null;
  uploaderName: string | null;
  usedBy: Array<{ id: string; title: string }>;
};

type AssetRow = {
  id: string;
  path: string;
  label: string | null;
  width: number | null;
  height: number | null;
  bytes: number | null;
  created_at: string;
  uploaded_by: string | null;
  app_users: { username: string; display_name: string | null } | null;
};

const COLUMNS = 'id, path, label, width, height, bytes, created_at, uploaded_by, app_users(username, display_name)';

async function withUsage(rows: AssetRow[]): Promise<MediaHeader[]> {
  const paths = rows.map((r) => r.path);
  const usage = paths.length
    ? (unwrap(await getDb().from('tournaments').select('id, title, banner_path').in('banner_path', paths), 'media.usage') as Array<{ id: string; title: string; banner_path: string }>)
    : [];
  return rows.map((r) => ({
    id: r.id,
    url: publicStorageUrl(r.path) ?? '',
    path: r.path,
    label: r.label,
    width: r.width,
    height: r.height,
    bytes: r.bytes,
    createdAt: r.created_at,
    uploadedBy: r.uploaded_by,
    uploaderName: r.app_users ? (r.app_users.display_name ?? r.app_users.username) : null,
    usedBy: usage.filter((u) => u.banner_path === r.path).map((u) => ({ id: u.id, title: u.title })),
  }));
}

function requireLibraryUser(user: SessionUser): void {
  if (!can(toActor(user), 'tournament.create')) throw new AppError('forbidden');
}

/** Вкладка «Шапки»: владелец видит всё, организатор — свои загрузки. */
export async function listHeaders(user: SessionUser): Promise<MediaHeader[]> {
  requireLibraryUser(user);
  let q = getDb().from('media_assets').select(COLUMNS).eq('kind', 'tournament_header').order('created_at', { ascending: false }).limit(300);
  if (!can(toActor(user), 'media.manage')) q = q.eq('uploaded_by', user.id);
  return withUsage(unwrap(await q, 'media.list') as unknown as AssetRow[]);
}

/** Шапки, которые можно поставить этому турниру: свои и владельца турнира (для судьи/помощника с правом правки). */
export async function listHeadersForTournament(user: SessionUser, tournamentId: string): Promise<MediaHeader[]> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.edit');
  let q = getDb().from('media_assets').select(COLUMNS).eq('kind', 'tournament_header').order('created_at', { ascending: false }).limit(60);
  if (!can(toActor(user), 'media.manage')) q = q.in('uploaded_by', [...new Set([user.id, access.ownerId])]);
  return withUsage(unwrap(await q, 'media.list_for_tournament') as unknown as AssetRow[]);
}

async function insertAsset(user: SessionUser, file: File, label: string | null): Promise<{ id: string; path: string; width: number; height: number }> {
  const { count, error } = await getDb().from('media_assets').select('id', { count: 'exact', head: true }).eq('uploaded_by', user.id);
  if (error) unwrap({ data: null, error }, 'media.count');
  if (!can(toActor(user), 'media.manage') && (count ?? 0) >= MAX_HEADERS_PER_USER) {
    throw new AppError('validation', `В библиотеке уже ${MAX_HEADERS_PER_USER} ваших шапок. Попросите владельца очистить неиспользуемые`);
  }
  const image = await processUploadedImage(file, 'tournament_banner');
  const path = await uploadPublicImage('tournaments', image);
  const inserted = await getDb()
    .from('media_assets')
    .insert({ kind: 'tournament_header', path, width: image.width, height: image.height, bytes: image.buffer.byteLength, label, uploaded_by: user.id })
    .select('id')
    .single();
  if (inserted.error) {
    await removePublicImage(path);
    unwrap(inserted, 'media.insert');
  }
  return { id: (inserted.data as { id: string }).id, path, width: image.width, height: image.height };
}

export async function uploadHeader(user: SessionUser, file: File, label: string | null, meta: RequestMeta): Promise<string> {
  requireLibraryUser(user);
  const asset = await insertAsset(user, file, label);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'media.header_uploaded', objectType: 'media_asset', objectId: asset.id, after: { width: asset.width, height: asset.height, label }, ip: meta.ip, userAgent: meta.userAgent });
  return asset.id;
}

/** Загрузка с экрана турнира: файл попадает в библиотеку и сразу ставится шапкой. Прежний файл остаётся в библиотеке. */
export async function uploadAndSetTournamentHeader(user: SessionUser, tournamentId: string, file: File, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'tournament.edit');
  const asset = await insertAsset(user, file, null);
  unwrap(await getDb().from('tournaments').update({ banner_path: asset.path }).eq('id', tournamentId), 'media.set_banner');
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'tournament.banner_updated',
    objectType: 'tournament',
    objectId: tournamentId,
    tournamentId,
    after: { asset_id: asset.id, width: asset.width, height: asset.height },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}

export async function setTournamentHeader(user: SessionUser, tournamentId: string, assetId: string, meta: RequestMeta): Promise<void> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.edit');
  const asset = unwrapMaybe(await getDb().from('media_assets').select('id, path, uploaded_by').eq('id', assetId).eq('kind', 'tournament_header').maybeSingle(), 'media.asset') as {
    id: string;
    path: string;
    uploaded_by: string | null;
  } | null;
  // Чужие (не свои и не владельца турнира) шапки выглядят как несуществующие — защита от перебора id
  const allowed = asset && (can(toActor(user), 'media.manage') || asset.uploaded_by === user.id || asset.uploaded_by === access.ownerId);
  if (!asset || !allowed) throw new AppError('not_found', 'Шапка не найдена');
  unwrap(await getDb().from('tournaments').update({ banner_path: asset.path }).eq('id', tournamentId), 'media.set_banner');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'tournament.banner_selected', objectType: 'tournament', objectId: tournamentId, tournamentId, after: { asset_id: asset.id }, ip: meta.ip, userAgent: meta.userAgent });
}

/** Снять шапку с турнира. Файл остаётся в библиотеке. */
export async function unsetTournamentHeader(user: SessionUser, tournamentId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'tournament.edit');
  unwrap(await getDb().from('tournaments').update({ banner_path: null }).eq('id', tournamentId), 'media.unset_banner');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'tournament.banner_removed', objectType: 'tournament', objectId: tournamentId, tournamentId, ip: meta.ip, userAgent: meta.userAgent });
}

export async function renameHeader(user: SessionUser, assetId: string, label: string | null, meta: RequestMeta): Promise<void> {
  requireLibraryUser(user);
  let q = getDb().from('media_assets').update({ label }).eq('id', assetId);
  if (!can(toActor(user), 'media.manage')) q = q.eq('uploaded_by', user.id);
  const rows = unwrap(await q.select('id'), 'media.rename') as Array<{ id: string }>;
  if (rows.length === 0) throw new AppError('not_found', 'Шапка не найдена');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'media.header_renamed', objectType: 'media_asset', objectId: assetId, after: { label }, ip: meta.ip, userAgent: meta.userAgent });
}

function requireMediaManager(user: SessionUser): void {
  if (!can(toActor(user), 'media.manage')) throw new AppError('forbidden', 'Удалять шапки может только владелец платформы');
}

async function inUse(path: string): Promise<number> {
  const { count, error } = await getDb().from('tournaments').select('id', { count: 'exact', head: true }).eq('banner_path', path);
  if (error) unwrap({ data: null, error }, 'media.in_use');
  return count ?? 0;
}

export async function deleteHeader(user: SessionUser, assetId: string, meta: RequestMeta): Promise<void> {
  requireMediaManager(user);
  const asset = unwrapMaybe(await getDb().from('media_assets').select('id, path').eq('id', assetId).maybeSingle(), 'media.asset') as { id: string; path: string } | null;
  if (!asset) throw new AppError('not_found', 'Шапка не найдена');
  const used = await inUse(asset.path);
  if (used > 0) throw new AppError('conflict', `Шапка стоит в ${used} турнир(ах). Сначала замените её там`);
  unwrap(await getDb().from('media_assets').delete().eq('id', asset.id), 'media.delete');
  await removePublicImage(asset.path);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'media.header_deleted', objectType: 'media_asset', objectId: asset.id, before: { path: asset.path }, ip: meta.ip, userAgent: meta.userAgent });
}

/** «Очистить неиспользуемые»: удаляет файлы, которые не стоят ни в одном турнире и загружены раньше, чем olderThanDays дней назад. */
export async function purgeUnusedHeaders(user: SessionUser, olderThanDays: number, meta: RequestMeta): Promise<number> {
  requireMediaManager(user);
  const before = new Date(Date.now() - olderThanDays * 86_400_000).toISOString();
  const rows = unwrap(
    await getDb().from('media_assets').select('id, path').eq('kind', 'tournament_header').lt('created_at', before).limit(500),
    'media.purge_candidates',
  ) as Array<{ id: string; path: string }>;
  if (rows.length === 0) return 0;
  const used = unwrap(await getDb().from('tournaments').select('banner_path').in('banner_path', rows.map((r) => r.path)), 'media.purge_usage') as Array<{ banner_path: string }>;
  const usedPaths = new Set(used.map((u) => u.banner_path));
  const victims = rows.filter((r) => !usedPaths.has(r.path));
  if (victims.length === 0) return 0;
  unwrap(await getDb().from('media_assets').delete().in('id', victims.map((v) => v.id)), 'media.purge');
  for (const v of victims) await removePublicImage(v.path);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'media.headers_purged', objectType: 'media_asset', after: { count: victims.length, older_than_days: olderThanDays }, ip: meta.ip, userAgent: meta.userAgent });
  return victims.length;
}
