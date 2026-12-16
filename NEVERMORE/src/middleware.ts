import { NextResponse, type NextRequest } from 'next/server';
import { buildSecurityHeaders } from '@/lib/security/security-headers.policy';
import { isLocalizedPath, pickLocale } from '@/lib/i18n/dictionaries';

const SESSION_COOKIE = 'nm_session';

/**
 * Middleware даёт только быстрый редирект и заголовки безопасности (SEC-4, SEC-15).
 * Настоящая проверка доступа выполняется в каждом серверном действии, API-роуте и странице.
 * На /tma/* cookie-редирект не распространяется: Mini App авторизуется Bearer-токеном (SEC-22).
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if ((pathname === '/panel' || pathname.startsWith('/panel/')) && !request.cookies.get(SESSION_COOKIE)?.value) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  const nonce = btoa(crypto.randomUUID());
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const isHttps = forwardedProto ? forwardedProto === 'https' : request.nextUrl.protocol === 'https:';
  const headers = buildSecurityHeaders({
    nonce,
    pathname,
    isDev: process.env.NODE_ENV === 'development',
    isHttps,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  // Язык публичных страниц (2.4): панель, Mini App и API — всегда по-русски
  requestHeaders.set(
    'x-nm-locale',
    isLocalizedPath(pathname) ? pickLocale(request.cookies.get('nm_lang')?.value, request.headers.get('accept-language')) : 'ru',
  );
  // Next.js берёт nonce из CSP запроса и проставляет его своим скриптам
  requestHeaders.set('content-security-policy', headers['Content-Security-Policy'] ?? '');

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|brand/|media/|favicon.ico|robots.txt).*)',
      missing: [{ type: 'header', key: 'next-router-prefetch' }],
    },
  ],
};
