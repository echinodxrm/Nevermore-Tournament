import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonError } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { getCurrentUser } from '@/features/auth/auth.service';
import { getDisputeScreenshot } from '@/features/disputes/disputes.service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const query = z.object({ tournamentId: z.string().uuid() });

/** Скриншот к жалобе: приватный файл, только сотрудникам турнира. */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError('unauthorized');
    const parsed = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!parsed.success || !z.string().uuid().safeParse(params.id).success) throw new AppError('validation', 'Неверный запрос');
    const bytes = await getDisputeScreenshot(user, parsed.data.tournamentId, params.id);
    return new NextResponse(new Uint8Array(bytes), {
      headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" },
    });
  } catch (error) {
    return jsonError(error, 'disputes.screenshot');
  }
}
