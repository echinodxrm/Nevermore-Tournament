import 'server-only';
import { getDb, unwrapMaybe } from '@/lib/database.client';
import { TtlCache } from '@/lib/ttl-cache';
import { getPublicTournament } from '@/features/public/public-data.service';
import type { OverlayData, OverlayRow } from '@/features/overlay/overlay-view.helpers';

export type { OverlayData };

/**
 * Данные оверлея OBS (5Б): только опубликованные игры и только публичный турнир —
 * ровно то, что зритель видит на странице события. Ссылку можно отдать оператору трансляции:
 * в ней нет секретов, лишь id группы.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cache = new TtlCache<OverlayData | null>(10_000, 500);

async function load(groupId: string): Promise<OverlayData | null> {
  const g = unwrapMaybe(
    await getDb().from('groups').select('id, tournaments(slug, publish_status, is_visible)').eq('id', groupId).maybeSingle(),
    'overlay.group',
  ) as unknown as { id: string; tournaments: { slug: string; publish_status: string; is_visible: boolean } | null } | null;
  const t = g?.tournaments;
  if (!t || t.publish_status !== 'published' || !t.is_visible) return null;
  const page = await getPublicTournament(t.slug);
  if (!page) return null;
  const stage = page.stages.find((s) => s.groups.some((x) => x.id === groupId));
  const group = stage?.groups.find((x) => x.id === groupId);
  if (!stage || !group) return null;
  const table = page.standings[groupId];
  // Игр ещё не было — показываем состав группы с нулями, чтобы оверлей можно было настроить заранее
  const rows: OverlayRow[] = table
    ? table.rows.map((r) => ({ teamId: r.team.slug, rank: r.rank, name: r.team.name, tag: r.team.tag, logoUrl: r.team.logoUrl, total: r.total, kills: r.kills, wwcd: r.wwcd, games: r.games }))
    : group.slots
        .filter((s) => s.team)
        .map((s, i) => ({ teamId: s.team?.slug ?? String(i), rank: i + 1, name: s.team?.name ?? '—', tag: s.team?.tag ?? '?', logoUrl: s.team?.logoUrl ?? null, total: 0, kills: 0, wwcd: 0, games: 0 }));
  return {
    tournament: { title: page.tournament.title, slug: page.tournament.slug },
    stage: { name: stage.name, isFinal: stage.isFinal },
    group: { id: group.id, name: group.name },
    gamesPublished: table?.gamesPublished ?? 0,
    gamesTotal: table?.gamesTotal ?? stage.gamesCount,
    rows,
    generatedAt: new Date().toISOString(),
  };
}

export async function getOverlayData(groupId: string): Promise<OverlayData | null> {
  if (!UUID.test(groupId)) return null;
  return cache.getOrLoad(groupId.toLowerCase(), () => load(groupId));
}
