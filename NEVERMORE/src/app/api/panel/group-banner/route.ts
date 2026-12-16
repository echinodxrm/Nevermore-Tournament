import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonError } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { getCurrentUser } from '@/features/auth/auth.service';
import { renderBanner } from '@/features/banners/group-banner.service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const query = z.object({ tournamentId: z.string().uuid(), groupId: z.string().uuid(), download: z.enum(['1']).optional() });

/** PNG баннера группы: превью в панели и скачивание. */
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError('unauthorized');
    const parsed = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success) throw new AppError('validation', 'Неверный запрос');
    const png = await renderBanner(user, parsed.data.tournamentId, parsed.data.groupId);
    return new NextResponse(new Uint8Array(png), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(parsed.data.download ? { 'Content-Disposition': `attachment; filename="banner-${parsed.data.groupId.slice(0, 8)}.png"` } : {}),
      },
    });
  } catch (error) {
    return jsonError(error, 'group.banner');
  }
}
