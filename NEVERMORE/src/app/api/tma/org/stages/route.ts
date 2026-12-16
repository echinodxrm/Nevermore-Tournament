import { jsonError, jsonOk } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { uuidField } from '@/lib/form-fields.schemas';
import { requireTma } from '@/features/tma/tma-route.server';
import { orgStages, requireTmaOrganizer } from '@/features/tma/tma-org.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/org/stages?t=<турнир> — стадии с обложками и заполнением групп. */
export async function GET(request: Request) {
  try {
    const user = requireTmaOrganizer(await requireTma(request));
    const t = uuidField.safeParse(new URL(request.url).searchParams.get('t'));
    if (!t.success) throw new AppError('validation', 'Неверный турнир');
    return jsonOk({ items: await orgStages(user, t.data) });
  } catch (error) {
    return jsonError(error, 'tma.org.stages');
  }
}
