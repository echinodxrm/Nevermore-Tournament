import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requireTma, readTmaWrite } from '@/features/tma/tma-route.server';
import { listRegistrations, registerSlot } from '@/features/tma/tma-player.service';
import { tmaRegisterSchema } from '@/features/tma/tma-player.schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/registrations — приглашения команд капитана с живой занятостью групп. */
export async function GET(request: Request) {
  try {
    const principal = await requireTma(request);
    return jsonOk({ items: await listRegistrations(principal.telegramUserId) });
  } catch (error) {
    return jsonError(error, 'tma.registrations.list');
  }
}

/** POST /api/tma/registrations — занять/сменить слот. Права и окно проверяет RPC. */
export async function POST(request: Request) {
  try {
    const principal = await requireTma(request);
    const input = await readTmaWrite(request, principal, tmaRegisterSchema);
    const r = await registerSlot(principal.telegramUserId, input.qualificationId, input.groupId);
    return jsonOk({ groupName: r.groupName, items: await listRegistrations(principal.telegramUserId) });
  } catch (error) {
    return jsonError(error, 'tma.registrations.register');
  }
}
