import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { getCurrentUser } from '@/features/auth/auth.service';
import { commandItemsFor } from '@/features/command/command.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/panel/command — пункты палитры Ctrl+K: только то, к чему у пользователя есть доступ. */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError('unauthorized');
    return NextResponse.json({ ok: true, data: { items: await commandItemsFor(user) } }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return jsonError(error, 'panel.command');
  }
}
