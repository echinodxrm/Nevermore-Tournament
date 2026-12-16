import 'server-only';
import { headers } from 'next/headers';
import { getServerEnv } from '@/config/env.config';
import { AppError } from '@/lib/app-error.errors';
import { isSameOriginRequest } from '@/lib/security/request-origin.guard';

export type RequestMeta = { ip: string; userAgent: string | null };

const IP_FORMAT = /^[0-9a-fA-F:.]{3,45}$/;

/** IP клиента. Заголовкам прокси доверяем только при TRUST_PROXY_HEADERS=true (сайт за nginx). */
export function readClientIp(h: Headers, trustProxy: boolean): string {
  if (!trustProxy) return 'unknown';
  const real = h.get('x-real-ip')?.trim();
  if (real && IP_FORMAT.test(real)) return real;
  const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded && IP_FORMAT.test(forwarded)) return forwarded;
  return 'unknown';
}

export function getRequestMeta(): RequestMeta {
  const h = headers();
  const ua = h.get('user-agent');
  return { ip: readClientIp(h, getServerEnv().TRUST_PROXY_HEADERS), userAgent: ua ? ua.slice(0, 512) : null };
}

/** SEC-6: второй рубеж CSRF для серверных действий (первый — встроенная проверка Next.js). */
export function assertSameOrigin(): void {
  const h = headers();
  const ok = isSameOriginRequest({
    method: 'POST',
    origin: h.get('origin'),
    referer: h.get('referer'),
    host: h.get('x-forwarded-host') ?? h.get('host'),
    allowedOrigins: [getServerEnv().APP_BASE_URL],
    allowSameHost: process.env.NODE_ENV !== 'production',
  });
  if (!ok) throw new AppError('bad_origin');
}

/** Метаданные запроса для route handlers. */
export function requestMetaFrom(request: Request): RequestMeta {
  const ua = request.headers.get('user-agent');
  return { ip: readClientIp(request.headers, getServerEnv().TRUST_PROXY_HEADERS), userAgent: ua ? ua.slice(0, 512) : null };
}
