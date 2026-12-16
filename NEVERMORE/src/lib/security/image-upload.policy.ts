/**
 * SEC-9. Правила загрузки изображений. Чистый модуль (без sharp): тип определяется по сигнатуре
 * файла (magic bytes), а не по имени и не по Content-Type от клиента. SVG, GIF, HEIC и прочее
 * отклоняются. Перекодирование и удаление метаданных — в image-processing.server.ts.
 */
export type ImageKind = 'png' | 'jpeg' | 'webp';

export type ImagePurpose = 'team_logo' | 'tournament_banner' | 'template_background' | 'results_screenshot' | 'mascot' | 'ad_banner';

export const IMAGE_RULES: Record<ImagePurpose, { maxBytes: number; minSide: number; maxSide: number; maxPixels: number; label: string }> = {
  team_logo: { maxBytes: 3 * 1024 * 1024, minSide: 64, maxSide: 6000, maxPixels: 25_000_000, label: 'Логотип' },
  tournament_banner: { maxBytes: 5 * 1024 * 1024, minSide: 200, maxSide: 8000, maxPixels: 40_000_000, label: 'Баннер' },
  template_background: { maxBytes: 10 * 1024 * 1024, minSide: 400, maxSide: 8000, maxPixels: 50_000_000, label: 'Фон шаблона' },
  results_screenshot: { maxBytes: 5 * 1024 * 1024, minSide: 300, maxSide: 8000, maxPixels: 40_000_000, label: 'Скриншот' },
  mascot: { maxBytes: 5 * 1024 * 1024, minSide: 200, maxSide: 6000, maxPixels: 30_000_000, label: 'Маскот' },
  ad_banner: { maxBytes: 5 * 1024 * 1024, minSide: 120, maxSide: 8000, maxPixels: 40_000_000, label: 'Баннер рекламы' },
};

export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  return null;
}

export type ImageCheck = { ok: true; kind: ImageKind } | { ok: false; error: string };

/** Первичная проверка до декодирования: размер файла и сигнатура. */
export function checkImageBytes(bytes: Uint8Array, purpose: ImagePurpose): ImageCheck {
  const rule = IMAGE_RULES[purpose];
  if (bytes.length === 0) return { ok: false, error: 'Файл пустой' };
  if (bytes.length > rule.maxBytes) return { ok: false, error: `${rule.label}: файл больше ${Math.round(rule.maxBytes / 1024 / 1024)} МБ` };
  const kind = detectImageKind(bytes);
  if (!kind) return { ok: false, error: 'Поддерживаются только PNG, JPG и WEBP' };
  return { ok: true, kind };
}

/** Проверка размеров после чтения заголовка изображения. */
export function checkImageDimensions(width: number, height: number, purpose: ImagePurpose): ImageCheck | { ok: true } {
  const rule = IMAGE_RULES[purpose];
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return { ok: false, error: 'Не удалось прочитать изображение' };
  if (width < rule.minSide || height < rule.minSide) return { ok: false, error: `${rule.label}: минимум ${rule.minSide}×${rule.minSide} пикселей` };
  if (width > rule.maxSide || height > rule.maxSide || width * height > rule.maxPixels) {
    return { ok: false, error: `${rule.label}: слишком большое разрешение (до ${rule.maxSide} пикселей по стороне)` };
  }
  return { ok: true };
}
