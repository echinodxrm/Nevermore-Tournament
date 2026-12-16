import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requireTma, readTmaWrite } from '@/features/tma/tma-route.server';
import { declineSlot, listRegistrations } from '@/features/tma/tma-player.service';
import { tmaDeclineSchema } from '@/features/tma/tma-player.schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/tma/registrations/decline — отказ от стадии; слот уходит резерву. */
export async function POST(request: Request) {
  try {
    const principal = await requireTma(request);
    const input = await readTmaWrite(request, principal, tmaDeclineSchema);
    await declineSlot(principal.telegramUserId, input.qualificationId);
    return jsonOk({ items: await listRegistrations(principal.telegramUserId) });
  } catch (error) {
    return jsonError(error, 'tma.registrations.decline');
  }
}
