import { jsonError, jsonOk } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { uuidField } from '@/lib/form-fields.schemas';
import { requestMetaFrom } from '@/lib/request-context.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { orgGroup, orgSlotAction, requireTmaOrganizer } from '@/features/tma/tma-org.service';
import { orgSlotActionSchema } from '@/features/tma/tma-org.helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/org/group?t=<турнир>&g=<группа> — слоты группы. */
export async function GET(request: Request) {
  try {
    const user = requireTmaOrganizer(await requireTma(request));
    const q = new URL(request.url).searchParams;
    const t = uuidField.safeParse(q.get('t'));
    const g = uuidField.safeParse(q.get('g'));
    if (!t.success || !g.success) throw new AppError('validation', 'Неверная группа');
    return jsonOk(await orgGroup(user, t.data, g.data));
  } catch (error) {
    return jsonError(error, 'tma.org.group');
  }
}

/** POST /api/tma/org/group — подтвердить / VIP / освободить слот. Права проверяет сервис панели. */
export async function POST(request: Request) {
  try {
    const principal = await requireTma(request);
    const user = requireTmaOrganizer(principal);
    const input = await readTmaWrite(request, principal, orgSlotActionSchema);
    return jsonOk(await orgSlotAction(user, input, requestMetaFrom(request)));
  } catch (error) {
    return jsonError(error, 'tma.org.slot');
  }
}
