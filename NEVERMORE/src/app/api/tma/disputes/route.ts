import { z } from 'zod';
import { jsonError, jsonOk } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { TokenBucketLimiter } from '@/lib/security/rate-limit.memory';
import { requireTma } from '@/features/tma/tma-route.server';
import { fileDispute, getTmaDisputes } from '@/features/disputes/disputes.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Жалобы: 5 в 10 минут на человека — защита от спама судьям
const limiter = new TokenBucketLimiter({ capacity: 5, refillPerSecond: 5 / 600 });
const fields = z.object({
  matchId: z.string().uuid('Неверная игра'),
  reason: z.string().trim().min(10, 'Опишите, что не так — хотя бы 10 символов').max(1000, 'До 1000 символов'),
});

/** GET /api/tma/disputes — опубликованные игры команд капитана за сутки и его жалобы. */
export async function GET(request: Request) {
  try {
    const p = await requireTma(request);
    return jsonOk(await getTmaDisputes(p.telegramUserId));
  } catch (error) {
    return jsonError(error, 'tma.disputes.get');
  }
}

/** POST /api/tma/disputes — multipart: matchId, reason, file (скриншот, необязательно). */
export async function POST(request: Request) {
  try {
    const p = await requireTma(request);
    if (!limiter.take(String(p.telegramUserId))) throw new AppError('rate_limited');
    const length = Number(request.headers.get('content-length') ?? '0');
    if (length > 6 * 1024 * 1024) throw new AppError('validation', 'Файл слишком большой — до 5 МБ');
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new AppError('validation', 'Неверный формат запроса');
    }
    const parsed = fields.safeParse({ matchId: form.get('matchId'), reason: form.get('reason') });
    if (!parsed.success) throw new AppError('validation', parsed.error.issues[0]?.message ?? 'Проверьте поля', { [String(parsed.error.issues[0]?.path[0] ?? 'form')]: parsed.error.issues[0]?.message ?? '' });
    const file = form.get('file');
    const id = await fileDispute(p.telegramUserId, { ...parsed.data, file: file instanceof File && file.size > 0 ? file : null });
    return jsonOk({ id });
  } catch (error) {
    return jsonError(error, 'tma.disputes.post');
  }
}
