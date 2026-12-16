import 'server-only';
import { SAFE_PUBLIC_PATH } from '@/lib/media-cache';

export const PUBLIC_BUCKET = 'public-media';
export const PRIVATE_BUCKET = 'private-media';

/**
 * Ссылка на файл публичного бакета (баннеры, логотипы) — через свой домен: `/media/<путь>`.
 * Браузер зрителя не ходит в Supabase напрямую: картинки работают и там, где домены Supabase
 * недоступны у провайдера. Пути проверяются по белому списку.
 */
export function publicStorageUrl(path: string | null): string | null {
  if (!path || !SAFE_PUBLIC_PATH.test(path)) return null;
  return `/media/${path}`;
}
