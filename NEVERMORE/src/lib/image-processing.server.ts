import 'server-only';
import sharp from 'sharp';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { checkImageBytes, checkImageDimensions, IMAGE_RULES, type ImagePurpose } from '@/lib/security/image-upload.policy';

export type ProcessedImage = { buffer: Buffer; contentType: 'image/png' | 'image/webp'; ext: 'png' | 'webp'; width: number; height: number };

/**
 * SEC-9. Файл от пользователя никогда не сохраняется как есть: проверка размера и сигнатуры,
 * чтение заголовка с лимитом пикселей (защита от «бомб»), перекодирование через sharp.
 * Метаданные (EXIF, GPS) не переносятся: sharp пишет их только при явном keepMetadata().
 *  - логотип команды → PNG до 512×512 (прозрачность сохраняется);
 *  - баннер турнира → WebP до 1920 по большей стороне.
 */
export async function processUploadedImage(file: File, purpose: ImagePurpose): Promise<ProcessedImage> {
  const rule = IMAGE_RULES[purpose];
  if (!(file instanceof File) || file.size === 0) throw new AppError('validation', 'Выберите файл изображения');
  if (file.size > rule.maxBytes) throw new AppError('validation', `${rule.label}: файл больше ${Math.round(rule.maxBytes / 1024 / 1024)} МБ`);

  const input = new Uint8Array(await file.arrayBuffer());
  const check = checkImageBytes(input, purpose);
  if (!check.ok) throw new AppError('validation', check.error);

  try {
    const source = sharp(input, { limitInputPixels: rule.maxPixels, failOn: 'error', pages: 1 });
    const meta = await source.metadata();
    const dims = checkImageDimensions(meta.width ?? Number.NaN, meta.height ?? Number.NaN, purpose);
    if (!dims.ok) throw new AppError('validation', 'error' in dims ? dims.error : 'Не удалось прочитать изображение');

    const pipeline = source.rotate();
    const output =
      purpose === 'mascot'
        ? // Маскот: прозрачность обязательна — PNG до 1200 по большей стороне
          await pipeline.resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
        : purpose === 'team_logo'
        ? await pipeline.resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
        : purpose === 'results_screenshot'
          ? // Скриншот итогов: мелкий текст должен читаться, поэтому до 2560 и высокое качество
            await pipeline.resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer({ resolveWithObject: true })
          : purpose === 'template_background'
          ? // Фон шаблона: координаты разметки считаются от этого файла, поэтому до 2560 и почти без потерь
            await pipeline.resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true }).webp({ quality: 92 }).toBuffer({ resolveWithObject: true })
          : await pipeline.resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
    return {
      buffer: output.data,
      contentType: purpose === 'team_logo' || purpose === 'mascot' ? 'image/png' : 'image/webp',
      ext: purpose === 'team_logo' || purpose === 'mascot' ? 'png' : 'webp',
      width: output.info.width,
      height: output.info.height,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.warn('image.process_failed', { purpose, error });
    throw new AppError('validation', 'Файл повреждён или не является изображением');
  }
}
