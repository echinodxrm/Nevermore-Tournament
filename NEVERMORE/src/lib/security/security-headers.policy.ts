/**
 * SEC-15. Заголовки безопасности. Чистая функция без Node API: используется в middleware (Edge runtime).
 * Mini App определяется только по префиксу пути /tma, а не по User-Agent.
 */
export const TMA_PATH_PREFIX = '/tma';
export const TELEGRAM_WEB_APP_SCRIPT = 'https://telegram.org/js/telegram-web-app.js';
export const TELEGRAM_FRAME_ANCESTORS = ['https://web.telegram.org', 'https://*.telegram.org'] as const;

export function isTmaPath(pathname: string): boolean {
  return pathname === TMA_PATH_PREFIX || pathname.startsWith(`${TMA_PATH_PREFIX}/`);
}

export type CspInput = {
  nonce: string;
  pathname: string;
  isDev: boolean;
};

export function buildContentSecurityPolicy(input: CspInput): string {
  const tma = isTmaPath(input.pathname);
  const scriptSrc = ["'self'", `'nonce-${input.nonce}'`, "'strict-dynamic'"];
  if (tma) scriptSrc.push('https://telegram.org');
  if (input.isDev) scriptSrc.push("'unsafe-eval'");

  // Картинки Supabase отдаются через свой домен (/media), браузер в Supabase не ходит
  const imgSrc = ["'self'", 'data:', 'blob:'];
  const connectSrc = ["'self'"];
  if (input.isDev) connectSrc.push('ws:');

  const frameAncestors = tma ? [...TELEGRAM_FRAME_ANCESTORS] : ["'none'"];

  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', scriptSrc],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', imgSrc],
    ['font-src', ["'self'"]],
    ['connect-src', connectSrc],
    ['frame-ancestors', frameAncestors],
    // Только плееры трансляций на странице турнира (YouTube без cookie, Twitch)
    ['frame-src', ['https://www.youtube-nocookie.com', 'https://player.twitch.tv']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
  ];
  if (!input.isDev) directives.push(['upgrade-insecure-requests', []]);
  return directives.map(([name, values]) => (values.length ? `${name} ${values.join(' ')}` : name)).join('; ');
}

export function buildSecurityHeaders(input: CspInput & { isHttps: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': buildContentSecurityPolicy(input),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  // X-Frame-Options не умеет списки доменов, поэтому для Mini App его не ставим: работает frame-ancestors
  if (!isTmaPath(input.pathname)) headers['X-Frame-Options'] = 'DENY';
  if (input.isHttps && !input.isDev) headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
  return headers;
}
