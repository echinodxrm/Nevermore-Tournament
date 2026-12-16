import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requestMetaFrom } from '@/lib/request-context.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { orgPresets, orgQuickCreate, requireTmaOrganizer } from '@/features/tma/tma-org.service';
import { orgQuickCreateSchema } from '@/features/tma/tma-org.helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET — готовые форматы; POST — создать турнир-черновик с форматом. Права и подписка — как в панели. */
export async function GET(request: Request) {
  try {
    requireTmaOrganizer(await requireTma(request));
    return jsonOk({ presets: orgPresets() });
  } catch (error) {
    return jsonError(error, 'tma.org.presets');
  }
}

export async function POST(request: Request) {
  try {
    const principal = await requireTma(request);
    const user = requireTmaOrganizer(principal);
    const input = await readTmaWrite(request, principal, orgQuickCreateSchema);
    return jsonOk(await orgQuickCreate(user, input, requestMetaFrom(request)));
  } catch (error) {
    return jsonError(error, 'tma.org.create');
  }
}
