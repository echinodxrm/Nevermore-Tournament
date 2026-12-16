/**
 * SEC-6. Проверка источника запроса для собственных POST-роутов и серверных действий.
 * Next.js дополнительно сверяет Origin и Host для server actions; эта проверка — второй рубеж.
 */
export type OriginCheckInput = {
  method: string;
  origin: string | null;
  referer: string | null;
  host: string | null;
  allowedOrigins: readonly string[];
  /**
   * Только для разработки: принять запрос, если Origin совпадает с Host запроса (сайт открыт
   * как 127.0.0.1:3000 или по IP в локальной сети, а APP_BASE_URL — http://localhost:3000).
   * Чужой сайт так не пройдёт: у него Origin другого хоста.
   */
  allowSameHost?: boolean;
};

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function toOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isSameOriginRequest(input: OriginCheckInput): boolean {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return true;
  const source = toOrigin(input.origin) ?? toOrigin(input.referer);
  if (!source) return false;
  const allowed = new Set(input.allowedOrigins.map((o) => toOrigin(o)).filter((o): o is string => o !== null));
  if (allowed.has(source)) return true;
  if (input.host) {
    const sourceHost = new URL(source).host;
    // Host может прийти с портом; сравниваем строго
    if (sourceHost === input.host && (allowed.size === 0 || input.allowSameHost === true)) return true;
  }
  return false;
}
