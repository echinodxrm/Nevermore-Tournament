import { jsonError, jsonOk } from '@/lib/api-response.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { closeOwnLfg } from '@/features/community/lfg.service';
import { lfgPostRefSchema } from '@/features/community/lfg.schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/tma/lfg/close — закрыть своё объявление. */
export async function POST(request: Request) {
  try {
    const p = await requireTma(request);
    const input = await readTmaWrite(request, p, lfgPostRefSchema);
    await closeOwnLfg(p.telegramUserId, input.postId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error, 'tma.lfg.close');
  }
}
