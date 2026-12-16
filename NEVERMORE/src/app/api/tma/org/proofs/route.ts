import { jsonError, jsonOk } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { uuidField } from '@/lib/form-fields.schemas';
import { requestMetaFrom } from '@/lib/request-context.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { orgProofDecision, orgProofs, requireTmaOrganizer } from '@/features/tma/tma-org.service';
import { orgProofDecisionSchema } from '@/features/tma/tma-org.helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/org/proofs?t=<турнир> — последние проверки и составы с проблемами. */
export async function GET(request: Request) {
  try {
    const user = requireTmaOrganizer(await requireTma(request));
    const t = uuidField.safeParse(new URL(request.url).searchParams.get('t'));
    if (!t.success) throw new AppError('validation', 'Неверный турнир');
    return jsonOk(await orgProofs(user, t.data));
  } catch (error) {
    return jsonError(error, 'tma.org.proofs');
  }
}

/** POST /api/tma/org/proofs — решение по составу с проблемой: принять или освободить. */
export async function POST(request: Request) {
  try {
    const principal = await requireTma(request);
    const user = requireTmaOrganizer(principal);
    const input = await readTmaWrite(request, principal, orgProofDecisionSchema);
    return jsonOk(await orgProofDecision(user, input, requestMetaFrom(request)));
  } catch (error) {
    return jsonError(error, 'tma.org.proofs.decide');
  }
}
