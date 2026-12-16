import 'server-only';
import { parseServerEnv, type ServerEnv } from '@/config/env.schema';

let cached: ServerEnv | null = null;

/** Проверенное окружение сервера. Ключи и секреты никогда не попадают в клиентский бандл (server-only). */
export function getServerEnv(): ServerEnv {
  if (!cached) cached = parseServerEnv(process.env);
  return cached;
}
