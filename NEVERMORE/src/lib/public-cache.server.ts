import 'server-only';
import { TtlCache } from '@/lib/ttl-cache';

/**
 * Кэш публичных данных (этап 6): страницы рендерятся динамически из-за CSP с nonce,
 * поэтому кэшируются данные, а не HTML. Срок — 15 секунд; любое изменение в панели
 * (revalidateEverything) сбрасывает кэш сразу. Один процесс сайта — один кэш.
 * Вызывающий получает копию: случайная правка массива на странице не испортит кэш.
 */
const TTL_MS = 15_000;
const cache = new TtlCache<unknown>(TTL_MS, 500);
let generation = 0;

export async function cachedPublic<T>(key: string, load: () => Promise<T>): Promise<T> {
  const gen = generation;
  const value = (await cache.getOrLoad(`${gen}:${key}`, load as () => Promise<unknown>)) as T;
  return structuredClone(value);
}

/** Сбросить всё (после любого изменения данных в панели). */
export function clearPublicCache(): void {
  generation += 1;
}
