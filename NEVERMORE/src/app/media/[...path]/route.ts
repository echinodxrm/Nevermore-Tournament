import { downloadPublicFile } from '@/lib/storage-upload.server';
import { requestMetaFrom } from '@/lib/request-context.server';
import { TokenBucketLimiter } from '@/lib/security/rate-limit.memory';
import { ByteLruCache, SAFE_PUBLIC_PATH, mediaContentType } from '@/lib/media-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// До 64 МБ картинок в памяти, файл — не больше 6 МБ (лимит загрузки баннеров 5 МБ)
const cache = new ByteLruCache(64 * 1024 * 1024, 6 * 1024 * 1024);
// Промахи кэша идут в Supabase: перебор несуществующих путей ограничен по IP
const misses = new TokenBucketLimiter({ capacity: 120, refillPerSecond: 2 });

const HEADERS = {
  'Cache-Control': 'public, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
  // Открытая напрямую картинка не может выполнить ничего своего
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-site',
};

function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff' } });
}

/** GET /media/<путь> — баннеры и логотипы из публичного бакета через свой домен. */
export async function GET(request: Request, { params }: { params: { path: string[] } }) {
  const path = (params.path ?? []).join('/');
  const type = mediaContentType(path);
  if (!SAFE_PUBLIC_PATH.test(path) || !type) return notFound();

  let body = cache.get(path);
  if (!body) {
    const ip = requestMetaFrom(request).ip;
    if (!misses.take(ip)) return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '30' } });
    const file = await downloadPublicFile(path);
    if (!file) return notFound();
    body = Uint8Array.from(file).buffer;
    cache.set(path, body);
  }
  return new Response(body, { status: 200, headers: { ...HEADERS, 'Content-Type': type, 'Content-Length': String(body.byteLength) } });
}
