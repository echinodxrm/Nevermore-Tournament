import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getServerEnv } from '@/config/env.config';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';

let client: SupabaseClient | null = null;

/**
 * SEC-2.6. Клиент Supabase с ключом service_role (в обход RLS). Только сервер:
 * модуль помечен server-only, ключ не попадает в клиентский бандл.
 */
export function getDb(): SupabaseClient {
  if (client) return client;
  const env = getServerEnv();
  client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  });
  return client;
}

export type DbError = { message: string; code?: string; details?: string | null };

/** Распаковка ответа Supabase. Текст ошибки БД пользователю не показывается — только в логах. */
export function unwrap<T>(res: { data: T | null; error: DbError | null }, context = 'db'): T {
  if (res.error) {
    if (res.error.code === '23505') throw new AppError('conflict');
    if (res.error.code === '23503') throw new AppError('conflict', 'Связанная запись не найдена или используется');
    if (res.error.code === '23514') {
      // Нарушено ограничение схемы: пользователю — «проверьте поля», в лог — какое именно
      logger.warn('db.check_violation', { context, message: res.error.message });
      throw new AppError('validation');
    }
    logger.error('db.error', { context, code: res.error.code, message: res.error.message });
    throw new AppError('internal');
  }
  return res.data as T;
}

export function unwrapMaybe<T>(res: { data: T | null; error: DbError | null }, context = 'db'): T | null {
  if (res.error) return unwrap(res, context);
  return res.data;
}
