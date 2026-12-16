import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { MatchStatusBadge } from '@/components/public/StatusBadges';
import { PanelTournamentsSubnav } from '@/components/layout/PanelTournamentsSubnav';
import { requirePageUser } from '@/features/auth/auth.guards';
import { listPanelSchedule } from '@/features/stages/stages-overview.service';
import { dayKey, formatTime, groupByDay } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

const RANGES = {
  today: { label: 'Сегодня', days: 1 },
  tomorrow: { label: 'Завтра', days: 1 },
  week: { label: 'Неделя', days: 7 },
} as const;
type RangeKey = keyof typeof RANGES;

/** Начало суток по МСК (UTC+3) для даты now + offsetDays. */
function mskDayStart(offsetDays: number): Date {
  const key = dayKey(new Date(Date.now() + offsetDays * 86_400_000).toISOString());
  return new Date(`${key}T00:00:00+03:00`);
}

export default async function PanelSchedulePage({ searchParams }: { searchParams: { range?: string } }) {
  const user = await requirePageUser('/panel/schedule');
  const range: RangeKey = searchParams.range === 'tomorrow' || searchParams.range === 'week' ? searchParams.range : 'today';
  const from = mskDayStart(range === 'tomorrow' ? 1 : 0);
  const to = new Date(from.getTime() + RANGES[range].days * 86_400_000);
  const { items, unscheduled } = await listPanelSchedule(user, from, to);
  const days = groupByDay(items);

  return (
    <div className="space-y-6">
      <PanelTournamentsSubnav />
      <UiPageHeader title="Расписание" hint="Игры ваших турниров по дням, время — МСК. Перенос времени делается на странице группы и отмечает игру «перенесён»." />
      <nav aria-label="Период" className="flex gap-1">
        {(Object.keys(RANGES) as RangeKey[]).map((key) => (
          <Link
            key={key}
            href={`/panel/schedule?range=${key}`}
            aria-current={range === key ? 'page' : undefined}
            className={`min-h-11 rounded-2xl px-4 py-2.5 text-sm font-medium ${range === key ? 'bg-accent text-white' : 'border border-line text-muted hover:text-white'}`}
          >
            {RANGES[key].label}
          </Link>
        ))}
      </nav>
      {unscheduled > 0 && (
        <p className="rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
          Игр без назначенного времени: {unscheduled}. Задайте старт групп в «Стадиях и группах».
        </p>
      )}
      {days.length === 0 ? (
        <StateEmpty title="Игр в этот период нет" hint="Выберите другой период или назначьте время групп." />
      ) : (
        days.map((day) => (
          <section key={day.key} className="space-y-3">
            <h2 className="nm-section-title">{day.label}</h2>
            <UiCard className="p-0">
              <ul className="divide-y divide-line/60">
                {day.items.map((m) => (
                  <li key={m.matchId}>
                    <Link href={`/panel/tournaments/${m.tournamentId}/groups/${m.groupId}`} className="flex flex-wrap items-center gap-3 p-4 hover:bg-raised">
                      <span className="w-14 text-lg font-black tabular-nums">{formatTime(m.startsAt)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">
                          {m.stageName} · {m.groupName} · Матч {m.gameNumber}
                        </div>
                        <div className="truncate text-xs text-muted">
                          {m.tournamentTitle}
                          {m.mapName ? ` · ${m.mapName}` : ''}
                        </div>
                      </div>
                      {m.hasResults && <UiBadge tone="ok">Есть результаты</UiBadge>}
                      <MatchStatusBadge status={m.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </UiCard>
          </section>
        ))
      )}
    </div>
  );
}
