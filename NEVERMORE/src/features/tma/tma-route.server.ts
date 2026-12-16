import 'server-only';
import type { ZodTypeAny, z } from 'zod';
import { AppError } from '@/lib/app-error.errors';
import { readBodyText } from '@/lib/api-response.server';
import { TokenBucketLimiter } from '@/lib/security/rate-limit.memory';
import { resolveTmaPrincipal, type TmaPrincipal } from '@/features/tma/tma-auth.service';

// Изменения из Mini App: 20 в минуту на пользователя Telegram (нажатия по группам, сохранение профиля).
const writes = new TokenBucketLimiter({ capacity: 20, refillPerSecond: 20 / 60 });

/** Bearer-токен Mini App → пользователь. Без cookie, поэтому CSRF-токен не нужен (SEC-22). */
export async function requireTma(request: Request): Promise<TmaPrincipal> {
  const principal = await resolveTmaPrincipal(request.headers.get('authorization'));
  if (!principal) throw new AppError('unauthorized', 'Сессия Mini App истекла — откройте приложение заново');
  return principal;
}

export async function readTmaWrite<S extends ZodTypeAny>(request: Request, principal: TmaPrincipal, schema: S, maxBytes = 4 * 1024): Promise<z.output<S>> {
  if (!writes.take(String(principal.telegramUserId))) throw new AppError('rate_limited');
  let json: unknown;
  try {
    json = JSON.parse(await readBodyText(request, maxBytes));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('validation', 'Ожидается JSON');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      fieldErrors[key] ??= issue.message;
    }
    throw new AppError('validation', Object.values(fieldErrors)[0] ?? 'Проверьте поля', fieldErrors);
  }
  return parsed.data;
}
