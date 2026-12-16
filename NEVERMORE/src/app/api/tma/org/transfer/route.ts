import { z } from 'zod';
import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requestMetaFrom } from '@/lib/request-context.server';
import { readTmaWrite, requireTma } from '@/features/tma/tma-route.server';
import { orgParseAnnouncement, orgTransfer, requireTmaOrganizer } from '@/features/tma/tma-org.service';
import { externalKeyFor, transferPlanSchema } from '@/features/transfer/transfer.helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST {text} — разобрать анонс в план (ничего не создаёт);
 * POST {plan} — создать турнир-черновик по плану (повтор не создаёт дубль).
 */
const bodySchema = z.union([z.object({ text: z.string().min(1).max(12_000) }), z.object({ plan: transferPlanSchema })]);

export async function POST(request: Request) {
  try {
    const principal = await requireTma(request);
    const user = requireTmaOrganizer(principal);
    // Анонс и план больше обычных форм — до 48 КБ
    const body = await readTmaWrite(request, principal, bodySchema, 48 * 1024);
    if ('text' in body) return jsonOk({ plan: await orgParseAnnouncement(body.text) });
    const plan = { ...body.plan, externalKey: body.plan.externalKey ?? externalKeyFor(body.plan) };
    return jsonOk(await orgTransfer(user, plan, requestMetaFrom(request)));
  } catch (error) {
    return jsonError(error, 'tma.org.transfer');
  }
}
