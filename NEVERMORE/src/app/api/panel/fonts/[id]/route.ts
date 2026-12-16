import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api-response.server';
import { AppError } from '@/lib/app-error.errors';
import { downloadPrivateFile, PRIVATE_FONTS_BUCKET } from '@/lib/storage-upload.server';
import { getCurrentUser } from '@/features/auth/auth.service';
import { fontFileForUser } from '@/features/templates/templates.service';

export const dynamic = 'force-dynamic';

/** Файл шрифта для превью в браузере (FontFace). Только тем, кто может пользоваться шрифтом. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError('unauthorized');
    if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new AppError('not_found');
    const font = await fontFileForUser(user, params.id);
    const bytes = await downloadPrivateFile(PRIVATE_FONTS_BUCKET, font.path);
    return new NextResponse(new Uint8Array(bytes), {
      headers: { 'Content-Type': font.format === 'otf' ? 'font/otf' : 'font/ttf', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (error) {
    return jsonError(error, 'templates.font');
  }
}
