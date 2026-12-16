import { jsonError, jsonOk } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { uuidField } from '@/lib/form-fields.schemas';
import { requireTma } from '@/features/tma/tma-route.server';
import { orgJournal, requireTmaOrganizer } from '@/features/tma/tma-org.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/org/journal?t=<турнир>[&s=<стадия>] — журнал регистрации. */
export async function GET(request: Request) {
  try {
    const user = requireTmaOrganizer(await requireTma(request));
    const q = new URL(request.url).searchParams;
    const t = uuidField.safeParse(q.get('t'));
    if (!t.success) throw new AppError('validation', 'Неверный турнир');
    const s = q.get('s') ? uuidField.safeParse(q.get('s')) : null;
    if (s && !s.success) throw new AppError('validation', 'Неверная стадия');
    return jsonOk(await orgJournal(user, t.data, s?.data ?? null));
  } catch (error) {
    return jsonError(error, 'tma.org.journal');
  }
}
