import 'server-only';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { logger } from '@/lib/app-logger.logger';
import { downloadPublicFile } from '@/lib/storage-upload.server';
import { BANNER_HEIGHT, BANNER_WIDTH, bannerGrid, fitText, type Rect } from '@/features/banners/group-banner.layout';

/**
 * Баннер группы 1920×1080: шапка турнира (если есть) под затемнением, название группы,
 * время старта по Москве, сетка слотов с логотипами. Шрифт — встроенный Inter.
 */

const FAMILY = 'NM Banner';
let fontsReady = false;

function ensureFonts(): void {
  if (fontsReady) return;
  for (const weight of ['Regular', 'SemiBold', 'Bold', 'Black']) {
    GlobalFonts.registerFromPath(path.join(process.cwd(), 'public', 'fonts', 'inter', `Inter-${weight}.otf`), FAMILY);
  }
  fontsReady = true;
}

const C = { bg: '#09070A', card: 'rgba(19,16,20,0.86)', line: 'rgba(255,255,255,0.10)', muted: '#A89EA4', accent: '#E50F18', accentText: '#FF5C64', gold: '#F4C451', white: '#FFFFFF' };

export type BannerSlot = { slotNumber: number; name: string | null; tag: string | null; logoPath: string | null };

export type BannerInput = {
  tournamentTitle: string;
  stageName: string;
  groupName: string;
  /** «29.11 · 18:00 МСК» */
  when: string | null;
  mapName: string | null;
  backgroundPath: string | null;
  capacity: number;
  slots: BannerSlot[];
};

function roundRect(ctx: SKRSContext2D, r: Rect, radius: number): void {
  ctx.beginPath();
  ctx.moveTo(r.x + radius, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, radius);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, radius);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, radius);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, radius);
  ctx.closePath();
}

async function loadPublic(p: string | null): Promise<Image | null> {
  if (!p) return null;
  try {
    const bytes = await downloadPublicFile(p);
    return bytes ? await loadImage(bytes) : null;
  } catch (error) {
    logger.warn('banner.image_failed', { error });
    return null;
  }
}

function drawCover(ctx: SKRSContext2D, img: Image, w: number, h: number): void {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

export async function renderGroupBanner(input: BannerInput): Promise<Buffer> {
  ensureFonts();
  const canvas = createCanvas(BANNER_WIDTH, BANNER_HEIGHT);
  const ctx = canvas.getContext('2d');
  const W = BANNER_WIDTH;
  const H = BANNER_HEIGHT;

  // Фон: шапка турнира под затемнением или фирменная тьма с красным светом
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const bg = await loadPublic(input.backgroundPath);
  if (bg) {
    drawCover(ctx, bg, W, H);
    ctx.fillStyle = 'rgba(9,7,10,0.78)';
    ctx.fillRect(0, 0, W, H);
  }
  const glow = ctx.createRadialGradient(W * 0.85, -100, 50, W * 0.85, -100, 900);
  glow.addColorStop(0, 'rgba(229,15,24,0.45)');
  glow.addColorStop(1, 'rgba(229,15,24,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const fade = ctx.createLinearGradient(0, H - 260, 0, H);
  fade.addColorStop(0, 'rgba(9,7,10,0)');
  fade.addColorStop(1, 'rgba(9,7,10,0.85)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, H - 260, W, 260);

  // Шапка: полоса акцента, турнир и стадия, крупно группа; справа — время
  ctx.fillStyle = C.accent;
  ctx.fillRect(96, 92, 10, 176);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.muted;
  ctx.font = `600 34px "${FAMILY}"`;
  const measure34 = (s: string) => ctx.measureText(s).width;
  ctx.fillText(fitText(`${input.tournamentTitle} · ${input.stageName}`, 1100, measure34), 136, 132);
  ctx.fillStyle = C.white;
  ctx.font = `900 132px "${FAMILY}"`;
  ctx.fillText(fitText(input.groupName, 1150, (s) => ctx.measureText(s).width), 128, 258);

  ctx.textAlign = 'right';
  if (input.when) {
    ctx.fillStyle = C.white;
    ctx.font = `800 72px "${FAMILY}"`;
    ctx.fillText(input.when, W - 96, 200);
  }
  const filled = input.slots.filter((s) => s.name).length;
  ctx.fillStyle = C.muted;
  ctx.font = `600 32px "${FAMILY}"`;
  const meta = [input.mapName, `${filled} из ${input.capacity} мест`].filter(Boolean).join(' · ');
  ctx.fillText(meta, W - 96, 254);
  ctx.textAlign = 'left';

  // Сетка слотов
  const total = Math.max(input.capacity, ...input.slots.map((s) => s.slotNumber), 1);
  const grid = bannerGrid(total);
  const bySlot = new Map(input.slots.map((s) => [s.slotNumber, s]));
  const logos = new Map<string, Image>();
  await Promise.all(
    [...new Set(input.slots.map((s) => s.logoPath).filter((p): p is string => !!p))].slice(0, 40).map(async (p) => {
      const img = await loadPublic(p);
      if (img) logos.set(p, img);
    }),
  );

  grid.cells.forEach((cell, i) => {
    const slot = bySlot.get(i + 1);
    const empty = !slot?.name;
    roundRect(ctx, cell, 18);
    ctx.fillStyle = empty ? 'rgba(19,16,20,0.55)' : C.card;
    ctx.fill();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2;
    ctx.stroke();

    const pad = Math.round(cell.h * 0.16);
    const numW = Math.round(cell.h * 0.62);
    // Номер слота
    ctx.fillStyle = empty ? 'rgba(255,255,255,0.25)' : C.accentText;
    ctx.font = `900 ${Math.round(cell.h * 0.42)}px "${FAMILY}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), cell.x + pad + numW / 2, cell.y + cell.h / 2 + 2);
    ctx.textAlign = 'left';

    const logoSize = cell.h - pad * 2;
    const lx = cell.x + pad + numW + Math.round(pad * 0.6);
    const ly = cell.y + pad;
    const logo = slot?.logoPath ? logos.get(slot.logoPath) : undefined;
    if (logo) {
      ctx.save();
      roundRect(ctx, { x: lx, y: ly, w: logoSize, h: logoSize }, 12);
      ctx.clip();
      const s = Math.max(logoSize / logo.width, logoSize / logo.height);
      ctx.drawImage(logo, lx + (logoSize - logo.width * s) / 2, ly + (logoSize - logo.height * s) / 2, logo.width * s, logo.height * s);
      ctx.restore();
    } else if (!empty) {
      roundRect(ctx, { x: lx, y: ly, w: logoSize, h: logoSize }, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = `800 ${Math.round(logoSize * 0.3)}px "${FAMILY}"`;
      ctx.textAlign = 'center';
      ctx.fillText((slot?.tag ?? '?').slice(0, 4), lx + logoSize / 2, ly + logoSize / 2 + 1);
      ctx.textAlign = 'left';
    }

    const tx = (empty ? cell.x + pad + numW : lx + logoSize) + Math.round(pad * 0.9);
    const maxW = cell.x + cell.w - pad - tx;
    if (empty) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = `600 ${Math.round(cell.h * 0.24)}px "${FAMILY}"`;
      ctx.fillText('свободно', tx, cell.y + cell.h / 2 + 2);
    } else {
      ctx.fillStyle = C.white;
      ctx.font = `800 ${Math.round(cell.h * 0.23)}px "${FAMILY}"`;
      ctx.fillText(fitText(slot?.name ?? '', maxW, (s) => ctx.measureText(s).width), tx, cell.y + cell.h * 0.4);
      ctx.fillStyle = C.muted;
      ctx.font = `600 ${Math.round(cell.h * 0.19)}px "${FAMILY}"`;
      ctx.fillText(fitText(slot?.tag ?? '', maxW, (s) => ctx.measureText(s).width), tx, cell.y + cell.h * 0.72);
    }
    ctx.textBaseline = 'alphabetic';
  });

  // Подвал: бренд
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = `900 30px "${FAMILY}"`;
  ctx.fillText('NEVERMORE', 96, H - 52);
  ctx.fillStyle = C.accent;
  ctx.fillRect(96, H - 44, 60, 4);
  return canvas.toBuffer('image/png');
}
