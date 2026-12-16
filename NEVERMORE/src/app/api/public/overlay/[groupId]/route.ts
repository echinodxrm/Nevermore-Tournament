import { NextResponse } from 'next/server';
import { logger } from '@/lib/app-logger.logger';
import { getOverlayData } from '@/features/overlay/overlay.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/public/overlay/:groupId — таблица группы для оверлея OBS. Публичные данные
 * (опубликованные игры публичного турнира), кэш 10 с в памяти, без cookie и без деталей ошибок.
 */
export async function GET(_req: Request, { params }: { params: { groupId: string } }) {
  try {
    const data = await getOverlayData(params.groupId);
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'public, max-age=5' } });
  } catch (error) {
    logger.error('overlay.api_failed', { error });
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
