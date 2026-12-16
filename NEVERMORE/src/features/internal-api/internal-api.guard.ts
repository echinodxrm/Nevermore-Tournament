import 'server-only';
import { getServerEnv } from '@/config/env.config';
import { getDb, unwrap } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { readBodyText } from '@/lib/api-response.server';
import {
  INTERNAL_HEADER_NONCE,
  INTERNAL_HEADER_SIGNATURE,
  INTERNAL_HEADER_TIMESTAMP,
  verifyInternalSignature,
} from '@/lib/security/internal-hmac.crypto';

const MAX_BODY_BYTES = 64 * 1024;

/**
 * SEC-7. Проверка запроса бота к /api/internal/*: HMAC-подпись, окно 60 секунд, одноразовый nonce.
 * Возвращает тело запроса (строкой) для дальнейшей zod-валидации в роуте.
 */
export async function verifyInternalApiRequest(request: Request): Promise<string> {
  const body = await readBodyText(request, MAX_BODY_BYTES);
  const url = new URL(request.url);
  const result = verifyInternalSignature({
    method: request.method,
    path: url.pathname,
    body,
    headers: {
      timestamp: request.headers.get(INTERNAL_HEADER_TIMESTAMP),
      nonce: request.headers.get(INTERNAL_HEADER_NONCE),
      signature: request.headers.get(INTERNAL_HEADER_SIGNATURE),
    },
    secret: getServerEnv().INTERNAL_API_SECRET,
  });
  if (!result.ok) {
    logger.warn('internal_api.rejected', { reason: result.reason, path: url.pathname });
    throw new AppError('unauthorized');
  }
  const fresh = unwrap(await getDb().rpc('register_internal_nonce', { p_nonce: result.nonce }), 'internal_api.nonce') as boolean;
  if (!fresh) {
    logger.warn('internal_api.replay', { path: url.pathname });
    throw new AppError('unauthorized');
  }
  return body;
}
