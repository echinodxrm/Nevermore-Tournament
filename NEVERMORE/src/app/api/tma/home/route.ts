import { jsonError, jsonOk } from '@/lib/api-response.server';
import { requireTma } from '@/features/tma/tma-route.server';
import { listPublicTournaments } from '@/features/public/public-data.service';
import { getAppearance } from '@/features/appearance/appearance.service';
import { adsForSlot } from '@/features/ads/ads.service';
import { bucketTournaments } from '@/features/tma/tma-home.helpers';
import { getServerEnv } from '@/config/env.config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tma/home — главная Mini App: тема и маскот, реклама, турниры по разделам. */
export async function GET(request: Request) {
  try {
    await requireTma(request);
    const [appearance, tournaments, homeAds, listAds] = await Promise.all([
      getAppearance(),
      listPublicTournaments(80),
      adsForSlot('tma_home', 2),
      adsForSlot('tma_tournaments', 2),
    ]);
    // За туннелем/прокси адрес запроса — внутренний (localhost), поэтому берём публичный адрес сайта
    const origin = new URL(getServerEnv().APP_BASE_URL).origin;
    const abs = (a: { id: string; title: string; subtitle: string | null; imageUrl: string | null; href: string }) => ({ ...a, href: `${origin}${a.href}` });
    return jsonOk({
      theme: appearance.theme,
      mascotUrl: appearance.mascotUrl,
      ads: { home: homeAds.map(abs), tournaments: listAds.map(abs) },
      site: origin,
      ...bucketTournaments(tournaments),
    });
  } catch (error) {
    return jsonError(error, 'tma.home');
  }
}
