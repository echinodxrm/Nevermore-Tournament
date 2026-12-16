import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { cachedPublic } from '@/lib/public-cache.server';
import { publicStorageUrl } from '@/lib/storage-url.helpers';
import { processUploadedImage } from '@/lib/image-processing.server';
import { removePublicImage, uploadPublicImage } from '@/lib/storage-upload.server';
import { writeAudit } from '@/features/audit/audit.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';
import { adLive, safeAdTarget, type AdFields, type AdSlot, type PublicAd } from '@/features/ads/ads.helpers';

type Row = {
  id: string;
  slot: AdSlot;
  title: string;
  subtitle: string | null;
  image_path: string | null;
  link_url: string;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  position: number;
  clicks: number;
  created_at: string;
};
const COLUMNS = 'id, slot, title, subtitle, image_path, link_url, is_active, starts_at, ends_at, position, clicks, created_at';

export type PanelAd = {
  id: string;
  slot: AdSlot;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  linkUrl: string;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  position: number;
  clicks: number;
  live: boolean;
};

function requireOwner(user: SessionUser): void {
  if (user.role !== 'owner') throw new AppError('forbidden', 'Рекламу настраивает только владелец');
}

function toPanel(r: Row, now: Date): PanelAd {
  return {
    id: r.id,
    slot: r.slot,
    title: r.title,
    subtitle: r.subtitle,
    imageUrl: publicStorageUrl(r.image_path),
    linkUrl: r.link_url,
    isActive: r.is_active,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    position: r.position,
    clicks: Number(r.clicks),
    live: adLive({ isActive: r.is_active, startsAt: r.starts_at, endsAt: r.ends_at }, now),
  };
}

/** Объявления места для страниц. Переход — через /go/ad/<id> (счётчик кликов). */
export async function adsForSlot(slot: AdSlot, limit = 3): Promise<PublicAd[]> {
  try {
    const all = await cachedPublic('ads', async () =>
      unwrap(await getDb().from('ad_placements').select(COLUMNS).eq('is_active', true).order('position').limit(200), 'ads.public') as unknown as Row[],
    );
    const now = new Date();
    return all
      .filter((r) => r.slot === slot && adLive({ isActive: r.is_active, startsAt: r.starts_at, endsAt: r.ends_at }, now))
      .slice(0, limit)
      .map((r) => ({ id: r.id, title: r.title, subtitle: r.subtitle, imageUrl: publicStorageUrl(r.image_path), href: `/go/ad/${r.id}` }));
  } catch {
    return [];
  }
}

export async function listAds(user: SessionUser): Promise<PanelAd[]> {
  requireOwner(user);
  const rows = unwrap(await getDb().from('ad_placements').select(COLUMNS).order('slot').order('position').limit(500), 'ads.list') as unknown as Row[];
  const now = new Date();
  return rows.map((r) => toPanel(r, now));
}

function fieldsToRow(f: AdFields) {
  return {
    slot: f.slot,
    title: f.title,
    subtitle: f.subtitle,
    link_url: f.linkUrl,
    is_active: f.isActive,
    starts_at: f.startsAt ? new Date(f.startsAt).toISOString() : null,
    ends_at: f.endsAt ? new Date(f.endsAt).toISOString() : null,
    position: f.position,
  };
}

export async function saveAd(user: SessionUser, id: string | null, fields: AdFields, file: File | null, meta: RequestMeta): Promise<string> {
  requireOwner(user);
  const db = getDb();
  const prev = id ? (unwrapMaybe(await db.from('ad_placements').select('id, image_path').eq('id', id).maybeSingle(), 'ads.prev') as { id: string; image_path: string | null } | null) : null;
  if (id && !prev) throw new AppError('not_found', 'Объявление не найдено');
  const imagePath = file ? await uploadPublicImage('site', await processUploadedImage(file, 'ad_banner')) : undefined;
  const row = { ...fieldsToRow(fields), ...(imagePath ? { image_path: imagePath } : {}) };
  const saved = id
    ? (unwrap(await db.from('ad_placements').update(row).eq('id', id).select('id').single(), 'ads.update') as { id: string })
    : (unwrap(await db.from('ad_placements').insert({ ...row, created_by: user.id }).select('id').single(), 'ads.create') as { id: string });
  if (imagePath && prev?.image_path) await removePublicImage(prev.image_path);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: id ? 'ad.updated' : 'ad.created', objectType: 'ad', objectId: saved.id, after: { slot: fields.slot, title: fields.title, active: fields.isActive }, ip: meta.ip, userAgent: meta.userAgent });
  return saved.id;
}

export async function deleteAd(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  requireOwner(user);
  const db = getDb();
  const prev = unwrapMaybe(await db.from('ad_placements').select('image_path, title').eq('id', id).maybeSingle(), 'ads.prev') as { image_path: string | null; title: string } | null;
  if (!prev) throw new AppError('not_found', 'Объявление не найдено');
  unwrap(await db.from('ad_placements').delete().eq('id', id), 'ads.delete');
  await removePublicImage(prev.image_path);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'ad.deleted', objectType: 'ad', objectId: id, before: { title: prev.title }, ip: meta.ip, userAgent: meta.userAgent });
}

/** Клик: +1 к счётчику и адрес перехода (только активное объявление со ссылкой https). */
export async function clickAd(id: string): Promise<string | null> {
  const { data, error } = await getDb().rpc('ad_click', { p_id: id });
  if (error) return null;
  return safeAdTarget(typeof data === 'string' ? data : null);
}
