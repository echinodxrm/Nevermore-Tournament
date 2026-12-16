import 'server-only';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { getServerEnv } from '@/config/env.config';
import { logger } from '@/lib/app-logger.logger';
import { askClaude, extractJsonObject } from '@/lib/claude.client.server';
import { AI_SVG_HEIGHT, AI_SVG_WIDTH, sanitizeSvg, verifySvg, type AiResultsData } from '@/features/results/results-ai-svg.helpers';
import { buildResultsSvg, buildStyleUserPrompt, DEFAULT_STYLE, parseStyle, STYLE_SYSTEM_PROMPT, type PosterStyle } from '@/features/results/results-ai-template';
import { getAppearance } from '@/features/appearance/appearance.service';
import { THEME_ACCENT_HEX } from '@/features/appearance/theme.helpers';

/**
 * Картинка итогов «Рисует ИИ» (Haiku 5.5, effort low): ИИ выбирает оформление, таблицу
 * по точным данным рисует шаблон, сервер проверяет SVG и переводит в PNG. Ошибка — null (текст).
 */
let fontsReady = false;
function ensureFonts(): void {
  if (fontsReady) return;
  for (const weight of ['Regular', 'SemiBold', 'Bold', 'Black']) {
    GlobalFonts.registerFromPath(path.join(process.cwd(), 'public', 'fonts', 'inter', `Inter-${weight}.otf`), 'Inter');
  }
  fontsReady = true;
}

export function aiImageAvailable(): boolean {
  return Boolean(getServerEnv().ANTHROPIC_API_KEY);
}

/**
 * Быстрый путь: Haiku выбирает только стиль (короткий JSON, ~2–5 с), таблицу рисует код.
 * Если ИИ не ответил — стиль по умолчанию в цвете сезонной темы. Цифры всегда точные.
 */
async function pickStyle(data: AiResultsData, themeAccent: { accent: string; glow: string }): Promise<PosterStyle> {
  const fallback = { ...DEFAULT_STYLE, accent: themeAccent.accent, glow: themeAccent.glow, subline: `${data.stage} · ${data.group}`.slice(0, 40) };
  try {
    const text = await askClaude({ system: STYLE_SYSTEM_PROMPT, messages: [{ role: 'user', content: buildStyleUserPrompt(data, themeAccent.accent) }], maxTokens: 300, timeoutMs: 20_000 });
    const style = parseStyle(extractJsonObject(text), themeAccent.accent);
    return { ...style, glow: style.glow || themeAccent.glow, subline: style.subline || fallback.subline };
  } catch (error) {
    logger.warn('autopost.ai_style_failed', { reason: error instanceof Error ? error.message.slice(0, 80) : 'unknown' });
    return fallback;
  }
}

export async function renderAiResultsImage(data: AiResultsData): Promise<Buffer | null> {
  if (!aiImageAvailable()) return null;
  try {
    const { theme } = await getAppearance();
    const style = await pickStyle(data, THEME_ACCENT_HEX[theme]);
    const svg = buildResultsSvg(data, style);
    // Подстраховка: шаблон проходит те же проверки, что и раньше ответ модели
    const clean = sanitizeSvg(svg);
    if (!clean.ok) throw new Error(`unsafe:${clean.reason}`);
    if (!verifySvg(clean.svg, data).ok) throw new Error('mismatch');
    ensureFonts();
    const image = await loadImage(Buffer.from(clean.svg));
    const canvas = createCanvas(AI_SVG_WIDTH, AI_SVG_HEIGHT);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#09070A';
    ctx.fillRect(0, 0, AI_SVG_WIDTH, AI_SVG_HEIGHT);
    ctx.drawImage(image, 0, 0, AI_SVG_WIDTH, AI_SVG_HEIGHT);
    return canvas.toBuffer('image/png');
  } catch (error) {
    logger.warn('autopost.ai_image_failed', { reason: error instanceof Error ? error.message.slice(0, 80) : 'unknown' });
    return null;
  }
}
