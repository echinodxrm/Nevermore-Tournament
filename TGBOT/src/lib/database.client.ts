import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { BotEnv } from '../config/env.schema.ts';

/** Бот работает с той же БД через service_role (6). Ключ живёт только в окружении бота. */
export function createDb(env: BotEnv): SupabaseClient {
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

type DbError = { message: string; code?: string };

/** Ошибка БД → исключение с кодом; текст запроса и данные в сообщение не попадают. */
export function must<T>(res: { data: T | null; error: DbError | null }, context: string): T {
  if (res.error) throw new Error(`db:${context}:${res.error.code ?? 'error'}:${res.error.message.slice(0, 200)}`);
  return res.data as T;
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, Math.max(0, ms));
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}
