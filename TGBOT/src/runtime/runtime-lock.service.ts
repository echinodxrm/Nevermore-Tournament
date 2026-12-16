import type { SupabaseClient } from '@supabase/supabase-js';
import { must, sleep } from '../lib/database.client.ts';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * Один активный экземпляр бота (6.1): аренда в bot_runtime_lock с heartbeat каждые 10 с
 * (срок 30 с). Потеря аренды — сигнал немедленно остановиться, чтобы не было двух ботов.
 */
export const LOCK_NAME = 'tgbot';

export async function acquireLock(db: SupabaseClient, holder: string, ttlSeconds = 30): Promise<boolean> {
  return must(await db.rpc('acquire_bot_lock', { p_name: LOCK_NAME, p_holder: holder, p_ttl_seconds: ttlSeconds }), 'lock.acquire') as boolean;
}

export function runHeartbeat(
  db: SupabaseClient,
  holder: string,
  status: () => Record<string, unknown>,
  onLost: () => void,
  signal: AbortSignal,
): Promise<void> {
  return (async () => {
    let failures = 0;
    while (!signal.aborted) {
      await sleep(10_000, signal);
      if (signal.aborted) break;
      try {
        const ok = must(
          await db.rpc('acquire_bot_lock', { p_name: LOCK_NAME, p_holder: holder, p_ttl_seconds: 30, p_status: status() }),
          'lock.heartbeat',
        ) as boolean;
        failures = 0;
        if (!ok) {
          logger.error('lock.lost');
          onLost();
          return;
        }
      } catch (error) {
        failures += 1;
        logger.error('lock.heartbeat_failed', { error, failures });
        // Без связи с БД дольше срока аренды продолжать нельзя: её мог взять другой экземпляр
        if (failures >= 2) {
          onLost();
          return;
        }
      }
    }
  })();
}

export async function releaseLock(db: SupabaseClient, holder: string): Promise<void> {
  try {
    await db.rpc('release_bot_lock', { p_name: LOCK_NAME, p_holder: holder });
  } catch (error) {
    logger.warn('lock.release_failed', { error });
  }
}
