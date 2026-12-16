import { NextResponse } from 'next/server';
import { clickAd } from '@/features/ads/ads.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** GET /go/ad/<id> — переход по рекламе: счётчик кликов и редирект на https-ссылку объявления. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const target = UUID.test(params.id) ? await clickAd(params.id) : null;
  const res = target ? NextResponse.redirect(target, 302) : NextResponse.redirect(new URL('/', request.url), 302);
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}
