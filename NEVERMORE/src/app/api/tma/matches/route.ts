import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requireTma } from '@/features/tma/tma-route.server';
import { listMatches } from '@/features/tma/tma-player.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/matches — ближайшие группы команд капитана. */
export async function GET(request: Request) {
  try {
    const principal = await requireTma(request);
    return jsonOk({ items: await listMatches(principal.telegramUserId) });
  } catch (error) {
    return jsonError(error, 'tma.matches');
  }
}
