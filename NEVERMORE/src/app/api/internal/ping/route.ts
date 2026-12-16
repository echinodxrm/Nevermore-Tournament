import { jsonError, jsonOk } from '@/lib/api-response.server';
import { verifyInternalApiRequest } from '@/features/internal-api/internal-api.guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/internal/ping — проверка канала бот → сайт (HMAC, SEC-7). Используется в healthcheck бота. */
export async function POST(request: Request) {
  try {
    await verifyInternalApiRequest(request);
    return jsonOk({ pong: true, time: new Date().toISOString() });
  } catch (error) {
    return jsonError(error, 'internal.ping');
  }
}
