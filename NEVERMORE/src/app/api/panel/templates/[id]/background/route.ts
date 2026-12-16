import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { downloadPrivateFile } from '@/lib/storage-upload.server';
import { getCurrentUser } from '@/features/auth/auth.service';
import { getTemplateForEdit } from '@/features/templates/templates.service';

export const dynamic = 'force-dynamic';

/** Фон шаблона для редактора (приватный файл; отдаётся только автору шаблона и владельцу платформы). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError('unauthorized');
    if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new AppError('not_found');
    const t = await getTemplateForEdit(user, params.id);
    if (!t.backgroundPath) throw new AppError('not_found');
    const bytes = await downloadPrivateFile(PRIVATE_BUCKET, t.backgroundPath);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': t.backgroundPath.endsWith('.png') ? 'image/png' : 'image/webp',
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return jsonError(error, 'templates.background');
  }
}
