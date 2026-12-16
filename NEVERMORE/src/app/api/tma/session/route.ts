import { z } from 'zod';
import { AppError } from '@/lib/app-error.errors';
import { jsonError, jsonOk, readBodyText } from '@/lib/api-response.server';
import { requestMetaFrom } from '@/lib/request-context.server';
import { TokenBucketLimiter } from '@/lib/security/rate-limit.memory';
import { INIT_DATA_MAX_LENGTH } from '@/lib/security/tma-init-data.crypto';
import { createTmaSession, resolveTmaPrincipal, revokeTmaSession } from '@/features/tma/tma-auth.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 10 входов в минуту на IP: initData проверяется HMAC, лимит защищает БД от флуда.
// Если IP неизвестен (нет TRUST_PROXY_HEADERS), действует общий, более широкий лимит.
const perIp = new TokenBucketLimiter({ capacity: 10, refillPerSecond: 10 / 60 });
const unknownIp = new TokenBucketLimiter({ capacity: 300, refillPerSecond: 5 });

const bodySchema = z.object({ initData: z.string().min(1).max(INIT_DATA_MAX_LENGTH) });

/**
 * POST /api/tma/session — вход Mini App по initData (SEC-21/22).
 * CSRF-токен не нужен: запрос не использует cookie, а подлинность доказывает подпись Telegram.
 */
export async function POST(request: Request) {
  try {
    const meta = requestMetaFrom(request);
    const allowed = meta.ip === 'unknown' ? unknownIp.take('all') : perIp.take(meta.ip);
    if (!allowed) throw new AppError('rate_limited');
    let json: unknown;
    try {
      json = JSON.parse(await readBodyText(request, 8 * 1024));
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('validation', 'Ожидается JSON');
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) throw new AppError('validation', 'Нет данных входа Telegram');
    const session = await createTmaSession(parsed.data.initData, meta);
    return jsonOk({
      token: session.token,
      expiresAt: session.expiresAt,
      startParam: session.startParam,
      user: { id: session.user.id, firstName: session.user.firstName, username: session.user.username },
      panel: session.panel ? { role: session.panel.role, username: session.panel.username } : null,
    });
  } catch (error) {
    return jsonError(error, 'tma.session.create');
  }
}

/** DELETE /api/tma/session — выход из Mini App (отзыв токена). */
export async function DELETE(request: Request) {
  try {
    const principal = await resolveTmaPrincipal(request.headers.get('authorization'));
    if (!principal) throw new AppError('unauthorized');
    await revokeTmaSession(principal);
    return jsonOk({ revoked: true });
  } catch (error) {
    return jsonError(error, 'tma.session.delete');
  }
}
