import { NextResponse } from 'next/server';
import { getDb, unwrap } from '@/lib/database.client';
import { getCurrentUser } from '@/features/auth/auth.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadPublishedGroupStandings } from '@/features/results/published-standings.service';
import { standingsCsv } from '@/features/import/google-sheet-link';
import { keySlug } from '@/features/transfer/transfer.helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = ['Стадия', 'Группа', 'Место', 'Тег', 'Команда', 'Игр', 'WWCD', 'Очки за место', 'Киллы', 'Очки за киллы', 'Всего'] as const;

/**
 * GET /panel/tournaments/<id>/export — итоги всех групп (опубликованные игры) в CSV для Excel
 * и Google Таблиц. Доступ — как к просмотру турнира в панели.
 */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: { code: 'unauthorized' } }, { status: 401 });
  try {
    await requireTournamentAccess(user, params.id, 'tournament.view');
  } catch {
    return NextResponse.json({ ok: false, error: { code: 'not_found' } }, { status: 404 });
  }
  const db = getDb();
  const t = unwrap(await db.from('tournaments').select('title').eq('id', params.id).single(), 'export.tournament') as { title: string };
  const groups = unwrap(
    await db.from('groups').select('id, name, position, stages!inner(name, position)').eq('tournament_id', params.id).limit(500),
    'export.groups',
  ) as unknown as Array<{ id: string; name: string; position: number; stages: { name: string; position: number } }>;
  groups.sort((a, b) => a.stages.position - b.stages.position || a.position - b.position);

  const rows: Array<Record<string, string | number>> = [];
  for (const g of groups) {
    const s = await loadPublishedGroupStandings(params.id, g.id);
    if (!s || s.gamesPublished === 0) continue;
    for (const r of s.standings.rows) {
      const team = s.teams.get(r.teamId);
      rows.push({
        Стадия: g.stages.name,
        Группа: g.name,
        Место: r.rank,
        Тег: team?.tag ?? '',
        Команда: team?.name ?? '',
        Игр: r.games,
        WWCD: r.wwcd,
        'Очки за место': r.placementPoints,
        Киллы: r.kills,
        'Очки за киллы': r.elimPoints,
        Всего: r.total,
      });
    }
  }
  const file = `${keySlug(t.title) || 'tournament'}-results.csv`;
  return new NextResponse(standingsCsv(rows, HEADERS), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'no-store',
    },
  });
}
