import Link from 'next/link';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { requirePageUser } from '@/features/auth/auth.guards';
import { listTablesOverview } from '@/features/stages/stages-overview.service';
import { formatGroupStart, groupStatusLabel } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function PanelTablesPage() {
  const user = await requirePageUser('/panel/tables');
  const groups = await listTablesOverview(user);
  const needsWork = groups.filter((g) => g.saved < g.games || g.published < g.saved || g.pendingCorrections > 0);

  return (
    <div className="space-y-6">
      <UiPageHeader title="Таблицы" hint="Ввод результатов по играм, публикация и итоговые таблицы групп. Сверху — группы, где есть незаполненные или неопубликованные игры." />
      {groups.length === 0 ? (
        <StateEmpty
          title="Пока нечего заполнять"
          hint="Здесь появятся группы, когда в турнире будут стадии и группы со статусом не «черновик». Создайте их в разделе «Турниры» → «Стадии и группы»."
        />
      ) : (
        <ul className="space-y-2">
          {[...needsWork, ...groups.filter((g) => !needsWork.includes(g))].map((g) => (
            <li key={g.groupId}>
              <Link
                href={`/panel/tournaments/${g.tournamentId}/groups/${g.groupId}/results`}
                className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-card p-4 transition hover:border-accent/60"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">
                    {g.stageName} · {g.groupName}
                  </div>
                  <div className="truncate text-xs text-muted">
                    {g.tournamentTitle} · {formatGroupStart(g.startsAt)} · {groupStatusLabel[g.groupStatus]}
                  </div>
                </div>
                <UiBadge tone={g.saved === g.games && g.games > 0 ? 'ok' : 'muted'}>
                  Введено {g.saved}/{g.games}
                </UiBadge>
                <UiBadge tone={g.published === g.saved && g.saved > 0 ? 'ok' : g.saved > g.published ? 'warn' : 'muted'}>
                  На сайте {g.published}/{g.games}
                </UiBadge>
                {g.pendingCorrections > 0 && <UiBadge tone="warn">Правки не опубликованы: {g.pendingCorrections}</UiBadge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">Импорт Excel/CSV, распознавание скриншотов и картинки таблиц — этап 5.</p>
    </div>
  );
}
