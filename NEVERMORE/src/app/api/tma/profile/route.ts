import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requireTma, readTmaWrite } from '@/features/tma/tma-route.server';
import { getProfile, saveProfile } from '@/features/tma/tma-player.service';
import { tmaProfileSchema } from '@/features/tma/tma-player.schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/profile — профиль игрока. */
export async function GET(request: Request) {
  try {
    const principal = await requireTma(request);
    return jsonOk({ profile: await getProfile(principal.telegramUserId) });
  } catch (error) {
    return jsonError(error, 'tma.profile.get');
  }
}

/** PUT /api/tma/profile — ник, PUBG ID, часовой пояс, уведомления. */
export async function PUT(request: Request) {
  try {
    const principal = await requireTma(request);
    const input = await readTmaWrite(request, principal, tmaProfileSchema);
    return jsonOk({ profile: await saveProfile(principal.telegramUserId, input) });
  } catch (error) {
    return jsonError(error, 'tma.profile.put');
  }
}
