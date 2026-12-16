import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requireTma } from '@/features/tma/tma-route.server';
import { orgTournaments, requireTmaOrganizer } from '@/features/tma/tma-org.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/org/tournaments — турниры организатора со счётчиками групп и команд. */
export async function GET(request: Request) {
  try {
    const user = requireTmaOrganizer(await requireTma(request));
    return jsonOk({ items: await orgTournaments(user) });
  } catch (error) {
    return jsonError(error, 'tma.org.tournaments');
  }
}
