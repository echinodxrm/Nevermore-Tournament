import { jsonError, jsonOk } from '@/lib/api-response.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { reportLfg } from '@/features/community/lfg.service';
import { lfgReportSchema } from '@/features/community/lfg.schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/tma/lfg/report — пожаловаться на объявление. */
export async function POST(request: Request) {
  try {
    const p = await requireTma(request);
    const input = await readTmaWrite(request, p, lfgReportSchema);
    await reportLfg(p.telegramUserId, input);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error, 'tma.lfg.report');
  }
}
