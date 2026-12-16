import 'server-only';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { downloadPrivateFile, downloadPublicFile, PRIVATE_FONTS_BUCKET } from '@/lib/storage-upload.server';
import { getDb, unwrap } from '@/lib/database.client';
import { logger } from '@/lib/app-logger.logger';
import { renderTable, type RenderCtx, type RenderOutcome, type RenderRow, type RenderTexts } from '@/features/templates/table-renderer';
import { layoutFontIds } from '@/features/templates/table-template.schema';
import type { TemplateFull } from '@/features/templates/templates.service';

/**
 * Серверная отрисовка PNG (@napi-rs/canvas, без системных шрифтов: встроенный Inter лежит в
 * public/fonts, шрифты организаторов скачиваются из приватного бакета и регистрируются один раз).
 */
const BUNDLED_FAMILY = 'NM Inter';
let bundledReady = false;
const registered = new Set<string>();

function ensureBundledFonts(): void {
  if (bundledReady) return;
  for (const weight of ['Regular', 'SemiBold', 'Bold', 'Black']) {
    GlobalFonts.registerFromPath(path.join(process.cwd(), 'public', 'fonts', 'inter', `Inter-${weight}.otf`), BUNDLED_FAMILY);
  }
  bundledReady = true;
}

async function ensureCustomFonts(ids: string[]): Promise<void> {
  const missing = ids.filter((id) => !registered.has(id));
  if (!missing.length) return;
  const rows = unwrap(await getDb().from('template_fonts').select('id, path').in('id', missing), 'render.fonts') as Array<{ id: string; path: string }>;
  for (const f of rows) {
    const bytes = await downloadPrivateFile(PRIVATE_FONTS_BUCKET, f.path);
    GlobalFonts.register(bytes, `nmf-${f.id}`);
    registered.add(f.id);
  }
}

export function canvasFamily(ref: string): string {
  return ref === 'inter' ? BUNDLED_FAMILY : `nmf-${ref}`;
}

export type RenderSource = { rows: RenderRow[]; texts: RenderTexts; logoPaths: Map<string, string> };

export async function renderTemplatePng(template: TemplateFull, source: RenderSource): Promise<{ png: Buffer; outcome: RenderOutcome }> {
  ensureBundledFonts();
  await ensureCustomFonts(layoutFontIds(template.layout));
  const background = template.backgroundPath ? await loadImage(await downloadPrivateFile(PRIVATE_BUCKET, template.backgroundPath)) : null;
  const logos = new Map<string, { image: Image; width: number; height: number }>();
  const needLogos = template.layout.columns.some((c) => c.field === 'logo');
  if (needLogos) {
    await Promise.all(
      [...source.logoPaths.entries()].slice(0, 40).map(async ([key, p]) => {
        try {
          const bytes = await downloadPublicFile(p);
          if (!bytes) return;
          const image = await loadImage(bytes);
          logos.set(key, { image, width: image.width, height: image.height });
        } catch (error) {
          logger.warn('render.logo_failed', { error });
        }
      }),
    );
  }
  const canvas = createCanvas(template.width, template.height);
  const ctx = canvas.getContext('2d') as unknown as RenderCtx<Image>;
  const outcome = renderTable({ ctx, width: template.width, height: template.height, layout: template.layout, background, logos, rows: source.rows, texts: source.texts, family: canvasFamily });
  return { png: canvas.toBuffer('image/png'), outcome };
}
