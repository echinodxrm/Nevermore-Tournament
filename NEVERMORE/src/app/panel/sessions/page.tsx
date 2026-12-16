import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { MatchStatusBadge } from '@/components/public/StatusBadges';
import { StageNotice } from '@/components/panel/StageNotice';
import { requirePageUser } from '@/features/auth/auth.guards';
import { listPanelSchedule, type ScheduleItem } from '@/features/stages/stages-overview.service';
import { dayKey, formatTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function PanelSessionsPage() {
  const user = await requirePageUser('/panel/sessions');
  const from = new Date(`${dayKey(new Date().toISOString())}T00:00:00+03:00`);
  const { items } = await listPanelSchedule(user, from, new Date(from.getTime() + 86_400_000));
  const byGroup = new Map<string, ScheduleItem[]>();
  for (const m of items) byGroup.set(m.groupId, [...(byGroup.get(m.groupId) ?? []), m]);

  return (
    <div className="space-y-6">
      <UiPageHeader title="Сессии" hint="Игровой вечер: группы сегодняшнего дня и их матчи (МСК). Отсюда — в слоты группы и ввод результатов." />
      {byGroup.size === 0 ? (
        <StateEmpty title="Сегодня игр нет" hint="Назначьте время групп в «Турниры» → «Стадии и группы» — они появятся здесь в день игр." />
      ) : (
        [...byGroup.values()].map((games) => {
          const first = games[0] as ScheduleItem;
          return (
            <UiCard key={first.groupId} as="section" className="space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold">
                    {first.stageName} · {first.groupName}
                  </h2>
                  <div className="text-xs text-muted">{first.tournamentTitle}</div>
                </div>
                <div className="flex gap-2 text-sm">
                  <Link href={`/panel/tournaments/${first.tournamentId}/groups/${first.groupId}`} className="text-accent-text hover:underline">
                    Слоты
                  </Link>
                  <Link href={`/panel/tournaments/${first.tournamentId}/groups/${first.groupId}/results`} className="text-accent-text hover:underline">
                    Результаты
                  </Link>
                </div>
              </div>
              <ul className="divide-y divide-line/60">
                {games.map((m) => (
                  <li key={m.matchId} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                    <span className="w-12 font-bold tabular-nums">{formatTime(m.startsAt)}</span>
                    <span className="flex-1">
                      Матч {m.gameNumber}
                      {m.mapName ? ` · ${m.mapName}` : ''}
                    </span>
                    <MatchStatusBadge status={m.status} />
                  </li>
                ))}
              </ul>
            </UiCard>
          );
        })
      )}
      <StageNotice
        title="ID и пароль лобби"
        stage={3}
        points={['Ввод Room ID и пароля матча с отправкой в тему чата через бота (/id)', 'Скрытие пароля после старта матча', 'Напоминания капитанам за 30, 15 и 5 минут']}
      />
    </div>
  );
}
