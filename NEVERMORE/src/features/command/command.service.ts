import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { listPanelTournaments } from '@/features/tournaments/tournaments.service';
import { siteConfig, type NavItem } from '@/config/nevermore.site-config';
import type { CommandItem } from '@/features/command/command-search';
import type { SessionUser } from '@/features/auth/auth.types';

/** Всё, куда можно перейти из палитры: разделы по правам, доступные турниры и их группы. */
export async function commandItemsFor(user: SessionUser): Promise<CommandItem[]> {
  const actor = toActor(user);
  const nav: NavItem[] = [...siteConfig.panelMenu, ...siteConfig.panelAccountMenu].filter((i: NavItem) => !i.requires || can(actor, i.requires));
  const items: CommandItem[] = [];
  if (can(actor, 'tournament.create')) items.push({ id: 'a-new', kind: 'action', label: 'Новый турнир', sub: 'создать черновик', href: '/panel/tournaments#create' });
  if (can(actor, 'news.manage')) items.push({ id: 'a-news', kind: 'action', label: 'Написать новость', sub: 'черновик в разделе «Новости»', href: '/panel/news' });
  items.push(...nav.map((n) => ({ id: `s-${n.href}`, kind: 'section' as const, label: n.label, sub: null, href: n.href })));

  const tournaments = await listPanelTournaments(user);
  for (const t of tournaments) {
    items.push({
      id: `t-${t.id}`,
      kind: 'tournament',
      label: t.title,
      sub: t.publishStatus === 'published' ? 'опубликован' : 'черновик',
      href: `/panel/tournaments/${t.id}`,
    });
  }
  if (tournaments.length > 0) {
    const titles = new Map(tournaments.map((t) => [t.id, t.title]));
    const groups = unwrap(
      await getDb()
        .from('groups')
        .select('id, name, tournament_id, stages(name)')
        .in('tournament_id', tournaments.slice(0, 100).map((t) => t.id))
        .order('starts_at', { ascending: false, nullsFirst: false })
        .limit(400),
      'command.groups',
    ) as unknown as Array<{ id: string; name: string; tournament_id: string; stages: { name: string } | null }>;
    for (const g of groups) {
      items.push({
        id: `g-${g.id}`,
        kind: 'group',
        label: g.name,
        sub: `${g.stages?.name ?? ''} — ${titles.get(g.tournament_id) ?? ''}`,
        href: `/panel/tournaments/${g.tournament_id}/groups/${g.id}`,
      });
    }
  }
  return items;
}
