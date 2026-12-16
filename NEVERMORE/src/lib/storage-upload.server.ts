import 'server-only';
import { randomUUID } from 'node:crypto';
import { getDb } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { PUBLIC_BUCKET } from '@/lib/storage-url.helpers';
import type { ProcessedImage } from '@/lib/image-processing.server';

export type PublicImageFolder = 'teams' | 'tournaments' | 'news' | 'site';
const OWN_PATH = /^(teams|tournaments|news|site)\/[0-9a-f-]{36}\.(png|webp)$/;

/** SEC-9: случайное имя (UUID), только перекодированный файл, публичный бакет без перезаписи. */
export async function uploadPublicImage(folder: PublicImageFolder, image: ProcessedImage): Promise<string> {
  const path = `${folder}/${randomUUID()}.${image.ext}`;
  const { error } = await getDb()
    .storage.from(PUBLIC_BUCKET)
    .upload(path, image.buffer, { contentType: image.contentType, cacheControl: '31536000', upsert: false });
  if (error) {
    logger.error('storage.upload_failed', { folder, message: error.message });
    throw new AppError('internal', 'Не удалось сохранить файл. Попробуйте ещё раз');
  }
  return path;
}

/** Удаление прежнего файла после замены. Сбой не ломает действие: файл-сирота виден в логах. */
export async function removePublicImage(path: string | null): Promise<void> {
  if (!path || !OWN_PATH.test(path)) return;
  const { error } = await getDb().storage.from(PUBLIC_BUCKET).remove([path]);
  if (error) logger.warn('storage.remove_failed', { path, message: error.message });
}

/** Приватные файлы (фоны шаблонов, шрифты, готовые картинки): только сервер, наружу — через свои роуты. */
export const PRIVATE_FONTS_BUCKET = 'private-fonts';

export async function uploadPrivateFile(bucket: string, path: string, body: Buffer | Uint8Array, contentType: string): Promise<void> {
  const { error } = await getDb().storage.from(bucket).upload(path, body, { contentType, upsert: false, cacheControl: '3600' });
  if (error) {
    logger.error('storage.private_upload_failed', { bucket, message: error.message });
    throw new AppError('internal', 'Не удалось сохранить файл. Попробуйте ещё раз');
  }
}

export async function downloadPrivateFile(bucket: string, path: string): Promise<Buffer> {
  const { data, error } = await getDb().storage.from(bucket).download(path);
  if (error || !data) {
    logger.error('storage.private_download_failed', { bucket, message: error?.message });
    throw new AppError('internal', 'Файл не найден в хранилище');
  }
  return Buffer.from(await data.arrayBuffer());
}

export async function removePrivateFile(bucket: string, path: string): Promise<void> {
  const { error } = await getDb().storage.from(bucket).remove([path]);
  if (error) logger.warn('storage.private_remove_failed', { bucket, message: error.message });
}

export async function downloadPublicFile(path: string): Promise<Buffer | null> {
  const { data, error } = await getDb().storage.from(PUBLIC_BUCKET).download(path);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}
