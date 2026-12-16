import { AppError } from '@/lib/app-error.errors';
import { jsonError, jsonOk } from '@/lib/api-response.server';
import { resolveTmaPrincipal } from '@/features/tma/tma-auth.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/me — кто я в Mini App (по Bearer-токену). */
export async function GET(request: Request) {
  try {
    const principal = await resolveTmaPrincipal(request.headers.get('authorization'));
    if (!principal) throw new AppError('unauthorized');
    return jsonOk({
      telegramUserId: principal.telegramUserId,
      panel: principal.panel ? { role: principal.panel.role, username: principal.panel.username } : null,
    });
  } catch (error) {
    return jsonError(error, 'tma.me');
  }
}
