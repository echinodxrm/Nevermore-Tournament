import { receiptByToken } from '@/features/payments/payments.service';

/**
 * Чек оплаты слота по ссылке из Google-таблицы организатора. Токен — 32 случайных hex-знака
 * (не угадать перебором); без индексации и без кэша на прокси.
 */
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const image = await receiptByToken(params.token).catch(() => null);
  if (!image) return new Response('Чек не найден', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(new Uint8Array(image), {
    headers: {
      'content-type': 'image/jpeg',
      'cache-control': 'private, max-age=300',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'no-referrer',
    },
  });
}
