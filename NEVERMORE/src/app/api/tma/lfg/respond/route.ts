import { jsonError, jsonOk } from '@/lib/api-response.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { respondLfg } from '@/features/community/lfg.service';
import { lfgRespondSchema } from '@/features/community/lfg.schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/tma/lfg/respond — откликнуться: автор получит ник в личку от бота. */
export async function POST(request: Request) {
  try {
    const p = await requireTma(request);
    const input = await readTmaWrite(request, p, lfgRespondSchema);
    await respondLfg(p.telegramUserId, input);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error, 'tma.lfg.respond');
  }
}
