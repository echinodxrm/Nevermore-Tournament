import 'server-only';
import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { AppError, httpStatusFor } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';

const NO_STORE = { 'Cache-Control': 'no-store' };

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ ok: true, data }, { status, headers: NO_STORE });
}

export function jsonError(error: unknown, context: string): NextResponse {
  if (error instanceof AppError && error.code !== 'internal') {
    return NextResponse.json(
      { ok: false, error: { code: error.code, message: error.userMessage, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) } },
      { status: httpStatusFor(error.code), headers: NO_STORE },
    );
  }
  const ref = randomBytes(4).toString('hex');
  logger.error('api.failed', { context, ref, error });
  return NextResponse.json(
    { ok: false, error: { code: 'internal', message: `Что-то пошло не так. Попробуйте ещё раз. Код ошибки: ${ref}`, ref } },
    { status: 500, headers: NO_STORE },
  );
}

/** Чтение тела с жёстким лимитом размера (защита от больших запросов). */
export async function readBodyText(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new AppError('validation', 'Слишком большой запрос');
  const text = await request.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new AppError('validation', 'Слишком большой запрос');
  return text;
}
