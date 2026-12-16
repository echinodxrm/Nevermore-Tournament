import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonError } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { getCurrentUser } from '@/features/auth/auth.service';
import { renderResultsImage } from '@/features/templates/results-image.service';

export const dynamic = 'force-dynamic';

const query = z.object({ tournamentId: z.string().uuid(), groupId: z.string().uuid(), templateId: z.string().uuid(), download: z.enum(['1']).optional() });

/**
 * PNG итогов группы по шаблону: превью и скачивание. В заголовках — какие места не вошли
 * в шаблон и сколько игр ещё не опубликовано (интерфейс предупреждает).
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError('unauthorized');
    const parsed = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) throw new AppError('validation', 'Неверный запрос');
    const { tournamentId, groupId, templateId, download } = parsed.data;
    const r = await renderResultsImage(user, tournamentId, groupId, templateId);
    return new NextResponse(new Uint8Array(r.png), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Nm-Skipped': r.skippedRanks.join(','),
        'X-Nm-Unpublished': String(r.unpublishedGames),
        ...(download ? { 'Content-Disposition': `attachment; filename="results-${groupId.slice(0, 8)}.png"` } : {}),
      },
    });
  } catch (error) {
    return jsonError(error, 'results.image');
  }
}
