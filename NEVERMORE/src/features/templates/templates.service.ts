import 'server-only';
import { randomUUID } from 'node:crypto';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { processUploadedImage } from '@/lib/image-processing.server';
import { PRIVATE_FONTS_BUCKET, removePrivateFile, uploadPrivateFile } from '@/lib/storage-upload.server';
import { checkFontBytes } from '@/lib/security/font-file.policy';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { layoutFitsImage, layoutFontIds, layoutSchema, newElementId, type PresetId, type TableLayout } from '@/features/templates/table-template.schema';
import { PRESET_SIZE, presetLayout } from '@/features/templates/table-renderer';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Библиотека шаблонов таблиц-картинок и шрифтов организатора. Владелец шаблона — автор;
 * владелец платформы видит все. В турнире можно использовать свои шаблоны и шаблоны владельца турнира.
 */
export const MAX_TEMPLATES_PER_USER = 50;
export const MAX_FONTS_PER_USER = 30;

export type TemplateSummary = { id: string; title: string; mode: 'grid' | 'preset'; width: number; height: number; updatedAt: string; ownerName: string | null; rows: number };
export type TemplateFull = TemplateSummary & { ownerId: string; layout: TableLayout; backgroundPath: string | null };
export type FontItem = { id: string; label: string; family: string; weight: number; italic: boolean; bytes: number; ownerId: string };

type TemplateRow = {
  id: string;
  owner_id: string;
  title: string;
  mode: 'grid' | 'preset';
  background_path: string | null;
  width: number;
  height: number;
  layout: unknown;
  updated_at: string;
  app_users: { username: string; display_name: string | null } | null;
};

const COLUMNS = 'id, owner_id, title, mode, background_path, width, height, layout, updated_at, app_users(username, display_name)';

function requireLibrary(user: SessionUser): void {
  if (!can(toActor(user), 'tournament.create')) throw new AppError('forbidden');
}

function isPlatformOwner(user: SessionUser): boolean {
  return can(toActor(user), 'media.manage');
}

function toFull(r: TemplateRow): TemplateFull {
  const parsed = layoutSchema.safeParse(r.layout);
  if (!parsed.success) throw new AppError('internal');
  return {
    id: r.id,
    ownerId: r.owner_id,
    title: r.title,
    mode: r.mode,
    width: r.width,
    height: r.height,
    updatedAt: r.updated_at,
    ownerName: r.app_users ? (r.app_users.display_name ?? r.app_users.username) : null,
    rows: parsed.data.rows.count,
    layout: parsed.data,
    backgroundPath: r.background_path,
  };
}

export async function listTemplates(user: SessionUser): Promise<TemplateSummary[]> {
  requireLibrary(user);
  let q = getDb().from('table_templates').select(COLUMNS).order('updated_at', { ascending: false }).limit(200);
  if (!isPlatformOwner(user)) q = q.eq('owner_id', user.id);
  const rows = unwrap(await q, 'templates.list') as unknown as TemplateRow[];
  return rows.map((r) => {
    const { layout: _l, backgroundPath: _b, ownerId: _o, ...summary } = toFull(r);
    return summary;
  });
}

/** Шаблон для правки: только автор или владелец платформы. Чужой выглядит как несуществующий. */
export async function getTemplateForEdit(user: SessionUser, id: string): Promise<TemplateFull> {
  requireLibrary(user);
  const row = unwrapMaybe(await getDb().from('table_templates').select(COLUMNS).eq('id', id).maybeSingle(), 'templates.get') as unknown as TemplateRow | null;
  if (!row || (row.owner_id !== user.id && !isPlatformOwner(user))) throw new AppError('not_found', 'Шаблон не найден');
  return toFull(row);
}

/** Шаблон для отрисовки в турнире: свой, владельца турнира или любой — для владельца платформы. */
export async function getTemplateForTournament(user: SessionUser, id: string, tournamentOwnerId: string): Promise<TemplateFull> {
  const row = unwrapMaybe(await getDb().from('table_templates').select(COLUMNS).eq('id', id).maybeSingle(), 'templates.get_for_tournament') as unknown as TemplateRow | null;
  if (!row || (row.owner_id !== user.id && row.owner_id !== tournamentOwnerId && !isPlatformOwner(user))) throw new AppError('not_found', 'Шаблон не найден');
  return toFull(row);
}

export async function listTemplatesForTournament(user: SessionUser, tournamentOwnerId: string): Promise<TemplateSummary[]> {
  let q = getDb().from('table_templates').select(COLUMNS).order('updated_at', { ascending: false }).limit(100);
  if (!isPlatformOwner(user)) q = q.in('owner_id', [...new Set([user.id, tournamentOwnerId])]);
  const rows = unwrap(await q, 'templates.list_for_tournament') as unknown as TemplateRow[];
  return rows.map((r) => {
    const { layout: _l, backgroundPath: _b, ownerId: _o, ...summary } = toFull(r);
    return summary;
  });
}

async function countOwned(table: 'table_templates' | 'template_fonts', userId: string): Promise<number> {
  const { count, error } = await getDb().from(table).select('id', { count: 'exact', head: true }).eq('owner_id', userId);
  if (error) unwrap({ data: null, error }, 'templates.count');
  return count ?? 0;
}

/** Начальная разметка «своего дизайна»: строки посередине, колонки место/название/итого — дальше организатор двигает. */
function starterGridLayout(width: number, height: number): TableLayout {
  const color = '#FFFFFF';
  const size = Math.max(14, Math.round(height / 45));
  return {
    version: 1,
    rows: { top: Math.round(height * 0.25), bottom: Math.round(height * 0.92), count: 16, offsets: null },
    columns: [
      { id: newElementId(), field: 'rank', x: Math.round(width * 0.06), width: Math.round(width * 0.08), align: 'center', size, color, weight: 900, font: 'inter', uppercase: false },
      { id: newElementId(), field: 'logo', x: Math.round(width * 0.16), width: Math.round(width * 0.07), align: 'center', size, color, weight: 700, font: 'inter', uppercase: false },
      { id: newElementId(), field: 'team', x: Math.round(width * 0.25), width: Math.round(width * 0.4), align: 'left', size, color, weight: 700, font: 'inter', uppercase: true },
      { id: newElementId(), field: 'wwcd', x: Math.round(width * 0.66), width: Math.round(width * 0.07), align: 'center', size, color, weight: 600, font: 'inter', uppercase: false },
      { id: newElementId(), field: 'place_pts', x: Math.round(width * 0.73), width: Math.round(width * 0.07), align: 'center', size, color, weight: 600, font: 'inter', uppercase: false },
      { id: newElementId(), field: 'elim_pts', x: Math.round(width * 0.8), width: Math.round(width * 0.07), align: 'center', size, color, weight: 600, font: 'inter', uppercase: false },
      { id: newElementId(), field: 'total', x: Math.round(width * 0.87), width: Math.round(width * 0.08), align: 'center', size, color, weight: 900, font: 'inter', uppercase: false },
    ],
    texts: [],
    highlight: { count: 0, color: '#FFD54F' },
    preset: null,
  };
}

export async function createGridTemplate(user: SessionUser, title: string, file: File, meta: RequestMeta): Promise<string> {
  requireLibrary(user);
  if (!isPlatformOwner(user) && (await countOwned('table_templates', user.id)) >= MAX_TEMPLATES_PER_USER) {
    throw new AppError('validation', `Не больше ${MAX_TEMPLATES_PER_USER} шаблонов`);
  }
  const image = await processUploadedImage(file, 'template_background');
  const path = `templates/${randomUUID()}.${image.ext}`;
  await uploadPrivateFile(PRIVATE_BUCKET, path, image.buffer, image.contentType);
  const inserted = await getDb()
    .from('table_templates')
    .insert({ owner_id: user.id, title, mode: 'grid', background_path: path, width: image.width, height: image.height, layout: starterGridLayout(image.width, image.height) })
    .select('id')
    .single();
  if (inserted.error) {
    await removePrivateFile(PRIVATE_BUCKET, path);
    unwrap(inserted, 'templates.create_grid');
  }
  const id = (inserted.data as { id: string }).id;
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'template.created', objectType: 'table_template', objectId: id, after: { mode: 'grid', width: image.width, height: image.height }, ip: meta.ip, userAgent: meta.userAgent });
  return id;
}

export async function createPresetTemplate(user: SessionUser, title: string, preset: PresetId, accent: string, rows: number, meta: RequestMeta): Promise<string> {
  requireLibrary(user);
  if (!isPlatformOwner(user) && (await countOwned('table_templates', user.id)) >= MAX_TEMPLATES_PER_USER) {
    throw new AppError('validation', `Не больше ${MAX_TEMPLATES_PER_USER} шаблонов`);
  }
  const layout = presetLayout(preset, accent, rows);
  const inserted = unwrap(
    await getDb()
      .from('table_templates')
      .insert({ owner_id: user.id, title, mode: 'preset', background_path: null, width: PRESET_SIZE.width, height: PRESET_SIZE.height, layout })
      .select('id')
      .single(),
    'templates.create_preset',
  ) as { id: string };
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'template.created', objectType: 'table_template', objectId: inserted.id, after: { mode: 'preset', preset }, ip: meta.ip, userAgent: meta.userAgent });
  return inserted.id;
}

/** Сохранение разметки из редактора: схема, границы картинки и права на шрифты проверяются здесь. */
export async function saveTemplateLayout(user: SessionUser, id: string, title: string, rawLayout: unknown, meta: RequestMeta): Promise<void> {
  const template = await getTemplateForEdit(user, id);
  const parsed = layoutSchema.safeParse(rawLayout);
  if (!parsed.success) throw new AppError('validation', `Разметка не сохранена: ${parsed.error.issues[0]?.message ?? 'ошибка'}`);
  const layout = parsed.data;
  if (template.mode === 'grid' && layout.preset !== null) throw new AppError('validation', 'У своего дизайна нет готового фона');
  if (template.mode === 'preset' && layout.preset === null) throw new AppError('validation', 'У готового шаблона должен быть выбран стиль');
  const outOfBounds = layoutFitsImage(layout, template.width, template.height);
  if (outOfBounds) throw new AppError('validation', outOfBounds);
  const fontIds = layoutFontIds(layout);
  if (fontIds.length) {
    const fonts = unwrap(await getDb().from('template_fonts').select('id, owner_id').in('id', fontIds), 'templates.fonts_check') as Array<{ id: string; owner_id: string }>;
    const allowed = fonts.filter((f) => f.owner_id === template.ownerId || f.owner_id === user.id || isPlatformOwner(user));
    if (allowed.length !== fontIds.length) throw new AppError('validation', 'Шрифт не найден — загрузите его в «Шаблоны → Шрифты»');
  }
  unwrap(await getDb().from('table_templates').update({ title, layout }).eq('id', id), 'templates.save');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'template.saved', objectType: 'table_template', objectId: id, after: { rows: layout.rows.count, columns: layout.columns.length, texts: layout.texts.length }, ip: meta.ip, userAgent: meta.userAgent });
}

export async function duplicateTemplate(user: SessionUser, id: string, meta: RequestMeta): Promise<string> {
  const t = await getTemplateForEdit(user, id);
  if (!isPlatformOwner(user) && (await countOwned('table_templates', user.id)) >= MAX_TEMPLATES_PER_USER) {
    throw new AppError('validation', `Не больше ${MAX_TEMPLATES_PER_USER} шаблонов`);
  }
  // Фон общий: копия ссылается на тот же файл, удалится он вместе с последним шаблоном
  const inserted = unwrap(
    await getDb()
      .from('table_templates')
      .insert({ owner_id: user.id, title: `${t.title} (копия)`.slice(0, 60), mode: t.mode, background_path: t.backgroundPath, width: t.width, height: t.height, layout: t.layout })
      .select('id')
      .single(),
    'templates.duplicate',
  ) as { id: string };
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'template.duplicated', objectType: 'table_template', objectId: inserted.id, after: { from: id }, ip: meta.ip, userAgent: meta.userAgent });
  return inserted.id;
}

export async function deleteTemplate(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  const t = await getTemplateForEdit(user, id);
  unwrap(await getDb().from('table_templates').delete().eq('id', id), 'templates.delete');
  if (t.backgroundPath) {
    const { count } = await getDb().from('table_templates').select('id', { count: 'exact', head: true }).eq('background_path', t.backgroundPath);
    if ((count ?? 0) === 0) await removePrivateFile(PRIVATE_BUCKET, t.backgroundPath);
  }
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'template.deleted', objectType: 'table_template', objectId: id, before: { title: t.title }, ip: meta.ip, userAgent: meta.userAgent });
}

// ---------------------------------------------------------------------
// Шрифты
// ---------------------------------------------------------------------

export async function listFonts(user: SessionUser, extraOwnerId?: string): Promise<FontItem[]> {
  requireLibrary(user);
  let q = getDb().from('template_fonts').select('id, owner_id, family, label, weight, italic, bytes').order('created_at', { ascending: false }).limit(200);
  if (!isPlatformOwner(user)) q = q.in('owner_id', [...new Set([user.id, ...(extraOwnerId ? [extraOwnerId] : [])])]);
  const rows = unwrap(await q, 'fonts.list') as Array<{ id: string; owner_id: string; family: string; label: string; weight: number; italic: boolean; bytes: number }>;
  return rows.map((r) => ({ id: r.id, ownerId: r.owner_id, family: r.family, label: r.label, weight: r.weight, italic: r.italic, bytes: r.bytes }));
}

export async function uploadFont(user: SessionUser, file: File, label: string | null, meta: RequestMeta): Promise<string> {
  requireLibrary(user);
  if (!isPlatformOwner(user) && (await countOwned('template_fonts', user.id)) >= MAX_FONTS_PER_USER) throw new AppError('validation', `Не больше ${MAX_FONTS_PER_USER} шрифтов`);
  if (!(file instanceof File) || file.size === 0) throw new AppError('validation', 'Выберите файл шрифта TTF или OTF');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkFontBytes(bytes);
  if (!check.ok) throw new AppError('validation', check.error);
  const path = `fonts/${randomUUID()}.${check.info.format}`;
  await uploadPrivateFile(PRIVATE_FONTS_BUCKET, path, bytes, check.info.format === 'otf' ? 'font/otf' : 'font/ttf');
  const finalLabel = (label ?? `${check.info.family} ${check.info.weight}${check.info.italic ? ' italic' : ''}`).slice(0, 80);
  const inserted = await getDb()
    .from('template_fonts')
    .insert({ owner_id: user.id, family: check.info.family, label: finalLabel, weight: check.info.weight, italic: check.info.italic, path, bytes: bytes.length })
    .select('id')
    .single();
  if (inserted.error) {
    await removePrivateFile(PRIVATE_FONTS_BUCKET, path);
    unwrap(inserted, 'fonts.insert');
  }
  const id = (inserted.data as { id: string }).id;
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'font.uploaded', objectType: 'template_font', objectId: id, after: { family: check.info.family, weight: check.info.weight }, ip: meta.ip, userAgent: meta.userAgent });
  return id;
}

export async function deleteFont(user: SessionUser, id: string, meta: RequestMeta): Promise<void> {
  requireLibrary(user);
  const font = unwrapMaybe(await getDb().from('template_fonts').select('id, owner_id, path').eq('id', id).maybeSingle(), 'fonts.get') as { id: string; owner_id: string; path: string } | null;
  if (!font || (font.owner_id !== user.id && !isPlatformOwner(user))) throw new AppError('not_found', 'Шрифт не найден');
  const users = unwrap(await getDb().from('table_templates').select('id, layout').eq('owner_id', font.owner_id).limit(200), 'fonts.usage') as Array<{ id: string; layout: unknown }>;
  const inUse = users.filter((t) => JSON.stringify(t.layout).includes(id)).length;
  if (inUse > 0) throw new AppError('conflict', `Шрифт используется в шаблонах (${inUse}). Сначала замените его там`);
  unwrap(await getDb().from('template_fonts').delete().eq('id', id), 'fonts.delete');
  await removePrivateFile(PRIVATE_FONTS_BUCKET, font.path);
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'font.deleted', objectType: 'template_font', objectId: id, ip: meta.ip, userAgent: meta.userAgent });
}

/** Файл шрифта для браузера (превью в редакторе) — тому, кто может им пользоваться. */
export async function fontFileForUser(user: SessionUser, id: string): Promise<{ path: string; format: 'ttf' | 'otf' }> {
  const font = unwrapMaybe(await getDb().from('template_fonts').select('owner_id, path').eq('id', id).maybeSingle(), 'fonts.file') as { owner_id: string; path: string } | null;
  if (!font) throw new AppError('not_found');
  if (font.owner_id !== user.id && !isPlatformOwner(user)) {
    // Судья/помощник видит превью шаблона владельца турнира: шрифт владельца турнира, где он в команде
    const { count } = await getDb().from('tournament_staff').select('id, tournaments!inner(owner_id)', { count: 'exact', head: true }).eq('user_id', user.id).eq('tournaments.owner_id', font.owner_id);
    if (!count) throw new AppError('not_found');
  }
  return { path: font.path, format: font.path.endsWith('.otf') ? 'otf' : 'ttf' };
}
