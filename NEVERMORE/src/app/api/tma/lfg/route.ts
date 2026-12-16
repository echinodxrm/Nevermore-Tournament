import { jsonError, jsonOk } from '@/lib/api-response.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { createLfg, listLfgForTma } from '@/features/community/lfg.service';
import { LFG_ROLES, lfgCreateSchema } from '@/features/community/lfg.schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/lfg?kind=player|team&role=… — лента и свои объявления с откликами. */
export async function GET(request: Request) {
  try {
    const p = await requireTma(request);
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind');
    const role = url.searchParams.get('role');
    return jsonOk(
      await listLfgForTma(p.telegramUserId, {
        kind: kind === 'player' || kind === 'team' ? kind : null,
        role: role && (LFG_ROLES as readonly string[]).includes(role) ? role : null,
      }),
    );
  } catch (error) {
    return jsonError(error, 'tma.lfg.get');
  }
}

/** POST /api/tma/lfg — новое объявление. */
export async function POST(request: Request) {
  try {
    const p = await requireTma(request);
    const input = await readTmaWrite(request, p, lfgCreateSchema);
    return jsonOk({ id: await createLfg(p.telegramUserId, input) });
  } catch (error) {
    return jsonError(error, 'tma.lfg.post');
  }
}
