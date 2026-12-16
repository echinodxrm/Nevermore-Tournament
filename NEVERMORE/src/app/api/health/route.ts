import { NextResponse } from 'next/server';
import { getDb } from '@/lib/database.client';
import { logger } from '@/lib/app-logger.logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health — healthcheck для Docker/VPS (9.4). Без деталей ошибок наружу. */
export async function GET() {
  const started = Date.now();
  let db: 'ok' | 'error' = 'ok';
  try {
    const { error } = await getDb().from('points_templates').select('id', { head: true, count: 'exact' }).limit(1);
    if (error) throw new Error(error.message);
  } catch (error) {
    db = 'error';
    logger.error('health.db_failed', { error });
  }
  return NextResponse.json(
    { ok: db === 'ok', db, latencyMs: Date.now() - started, time: new Date().toISOString() },
    { status: db === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
