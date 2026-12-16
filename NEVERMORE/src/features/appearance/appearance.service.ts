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
import { DEFAULT_SCHEDULE, isThemeId, parseSchedule, resolveTheme, type ThemeId, type ThemeSettings } from '@/features/appearance/theme.helpers';

/** Оформление сайта и Mini App: сезонная тема и маскот. Меняет только владелец платформы. */

export type Appearance = { theme: ThemeId; mascotUrl: string | null };

function requireOwner(user: SessionUser): void {
  if (user.role !== 'owner') throw new AppError('forbidden', 'Оформление меняет только владелец');
}

async function loadSettings(): Promise<ThemeSettings & { mascots: Partial<Record<ThemeId, string>> }> {
  const db = getDb();
  const [settingsRes, mascotsRes] = await Promise.all([
    db.from('site_settings').select('theme_mode, manual_theme, theme_schedule').eq('id', 1).maybeSingle(),
    db.from('site_mascots').select('theme, path'),
  ]);
  const row = unwrapMaybe(settingsRes, 'appearance.settings') as { theme_mode: string; manual_theme: string; theme_schedule: unknown } | null;
  const mascots = unwrap(mascotsRes, 'appearance.mascots') as Array<{ theme: string; path: string }>;
  return {
    mode: row?.theme_mode === 'manual' ? 'manual' : 'auto',
    manualTheme: isThemeId(row?.manual_theme) ? row!.manual_theme as ThemeId : 'default',
    schedule: row ? parseSchedule(row.theme_schedule) : DEFAULT_SCHEDULE,
    mascots: Object.fromEntries(mascots.filter((m) => isThemeId(m.theme)).map((m) => [m.theme, m.path])),
  };
}

/** Текущая тема и маскот для страниц. Ошибка базы не ломает сайт — обычная тема без маскота. */
export async function getAppearance(now = new Date()): Promise<Appearance> {
  try {
    const s = await cachedPublic('appearance', loadSettings);
    const theme = resolveTheme(s, now);
    return { theme, mascotUrl: publicStorageUrl(s.mascots[theme] ?? s.mascots.default ?? null) };
  } catch {
    return { theme: 'default', mascotUrl: null };
  }
}

export async function getAppearanceSettings(user: SessionUser) {
  requireOwner(user);
  const s = await loadSettings();
  return {
    ...s,
    current: resolveTheme(s, new Date()),
    mascotUrls: Object.fromEntries(Object.entries(s.mascots).map(([k, v]) => [k, publicStorageUrl(v)])) as Partial<Record<ThemeId, string | null>>,
  };
}

export async function saveThemeSettings(user: SessionUser, settings: ThemeSettings, meta: RequestMeta): Promise<void> {
  requireOwner(user);
  unwrap(
    await getDb()
      .from('site_settings')
      .upsert({ id: 1, theme_mode: settings.mode, manual_theme: settings.manualTheme, theme_schedule: settings.schedule, updated_at: new Date().toISOString() }, { onConflict: 'id' }),
    'appearance.save',
  );
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'site.theme', objectType: 'site', objectId: null, tournamentId: null, after: { mode: settings.mode, manual: settings.manualTheme, periods: settings.schedule.length }, ip: meta.ip, userAgent: meta.userAgent });
}

export async function setMascot(user: SessionUser, theme: ThemeId, file: File | null, meta: RequestMeta): Promise<void> {
  requireOwner(user);
  const db = getDb();
  const prev = unwrapMaybe(await db.from('site_mascots').select('path').eq('theme', theme).maybeSingle(), 'appearance.mascot_prev') as { path: string } | null;
  if (file) {
    const image = await processUploadedImage(file, 'mascot');
    const path = await uploadPublicImage('site', image);
    unwrap(await db.from('site_mascots').upsert({ theme, path, updated_at: new Date().toISOString() }, { onConflict: 'theme' }), 'appearance.mascot_set');
  } else {
    unwrap(await db.from('site_mascots').delete().eq('theme', theme), 'appearance.mascot_remove');
  }
  if (prev) await removePublicImage(prev.path);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: file ? 'site.mascot_set' : 'site.mascot_removed', objectType: 'site', objectId: null, tournamentId: null, after: { theme }, ip: meta.ip, userAgent: meta.userAgent });
}
