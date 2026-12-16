import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiTextarea } from '@/components/ui/UiTextarea';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { getAdventAdmin, type AdminDay } from '@/features/advent/advent-admin.service';
import {
  addCodesAction,
  commitSeedAction,
  createBadgeAction,
  createPoolAction,
  deleteBadgeAction,
  deletePoolAction,
  fillDaysAction,
  notifyWinnersAction,
  performDrawAction,
  saveDayAction,
  saveSeasonAction,
} from '@/features/advent/advent-admin.actions';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

function defaultYear(): number {
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <UiCard className="space-y-1">
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="text-2xl font-black tabular-nums">{value}</div>
    </UiCard>
  );
}

function DayRow({ d, seasonId, badges, pools, today }: { d: AdminDay; seasonId: string; badges: Array<{ value: string; label: string }>; pools: Array<{ value: string; label: string }>; today: number | null }) {
  const status = today === null ? null : d.dayNumber < today ? 'прошёл' : d.dayNumber === today ? 'сегодня' : null;
  return (
    <li>
      <details className="rounded-2xl border border-line bg-bg/30">
        <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3 text-sm">
          <span className="w-12 font-black tabular-nums">День {d.dayNumber}</span>
          <span className="min-w-0 flex-1 truncate">{d.title ?? <span className="text-muted">без названия</span>}</span>
          {d.isFat && <UiBadge tone="accent">особый</UiBadge>}
          {d.promoPoolId && <UiBadge tone="hi">промо</UiBadge>}
          {d.badgeId && <UiBadge tone="hi">значок</UiBadge>}
          <span className="tabular-nums text-muted">
            {d.points} оч · {d.tickets} 🎟 · открыли {d.opens}
          </span>
          {status && <UiBadge tone={status === 'сегодня' ? 'ok' : 'muted'}>{status}</UiBadge>}
        </summary>
        <div className="border-t border-line p-3">
          <UiActionForm action={saveDayAction} submitLabel={`Сохранить день ${d.dayNumber}`} fieldLabels={{ title: 'Название', points: 'Очки', tickets: 'Билеты' }}>
            <input type="hidden" name="seasonId" value={seasonId} />
            <input type="hidden" name="dayNumber" value={d.dayNumber} />
            <div className="grid gap-3 md:grid-cols-2">
              <UiInput id={`t-${d.dayNumber}`} label="Название (видно после открытия)" name="title" maxLength={60} defaultValue={d.title ?? ''} />
              <div className="grid grid-cols-2 gap-3">
                <UiInput id={`p-${d.dayNumber}`} label="Очки" name="points" type="number" min={0} max={100000} defaultValue={d.points} />
                <UiInput id={`k-${d.dayNumber}`} label="Билеты" name="tickets" type="number" min={0} max={1000} defaultValue={d.tickets} />
              </div>
              <UiSelect id={`b-${d.dayNumber}`} label="Значок" name="badgeId" defaultValue={d.badgeId ?? ''} options={[{ value: '', label: 'Без значка' }, ...badges]} />
              <UiSelect id={`pp-${d.dayNumber}`} label="Промокод из пула" name="promoPoolId" defaultValue={d.promoPoolId ?? ''} options={[{ value: '', label: 'Без промокода' }, ...pools]} />
            </div>
            <UiTextarea id={`dsc-${d.dayNumber}`} label="Описание" name="description" maxLength={300} rows={2} defaultValue={d.description ?? ''} />
            <UiCheckbox id={`fat-${d.dayNumber}`} name="isFat" label="Особый день" hint="Откроют только капитаны команд, сыгравших опубликованный матч за последние N дней (окно — в настройках сезона)" defaultChecked={d.isFat} />
          </UiActionForm>
        </div>
      </details>
    </li>
  );
}

export default async function AdventAdminPage({ searchParams }: { searchParams: { year?: string } }) {
  const user = await requirePagePermission('advent.manage', '/panel/advent');
  const yearParam = Number(searchParams.year);
  const a = await getAdventAdmin(user, Number.isInteger(yearParam) && yearParam > 2000 ? yearParam : null);
  const s = a.season;
  const year = s?.year ?? defaultYear();
  const badgeOptions = a.badges.map((b) => ({ value: b.id, label: `${b.emoji} ${b.title}` }));
  const poolOptions = a.pools.map((p) => ({ value: p.id, label: `${p.title} (свободно ${p.free})` }));
  const ended = s !== null && a.today !== null && a.today >= s.daysCount;

  return (
    <div className="space-y-6">
      <UiPageHeader
        eyebrow="Только владелец"
        title="Новогодний адвент"
        hint="Календарь в боте (/advent) и на сайте (иконка в углу, страница /advent). Открытия засчитываются на Telegram-аккаунт: один человек — один ящик в день."
        actions={
          <Link href="/advent" className="text-sm text-accent-text underline">
            Открыть на сайте
          </Link>
        }
      />

      {a.seasons.length > 1 && (
        <nav aria-label="Сезоны" className="flex flex-wrap gap-1.5">
          {a.seasons.map((x) => (
            <Link key={x.id} href={`/panel/advent?year=${x.year}`} className={`min-h-11 rounded-2xl px-4 py-2.5 text-sm font-medium ${x.year === s?.year ? 'bg-accent text-white' : 'border border-line text-muted'}`}>
              {x.year}
              {x.isEnabled ? ' · идёт' : ''}
            </Link>
          ))}
        </nav>
      )}

      {s && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Сегодня" value={a.today === null ? '—' : a.today < 1 ? `до старта ${1 - a.today} дн.` : a.today > s.daysCount ? 'завершён' : `день ${a.today}`} />
          <Stat label="Участников" value={a.stats.participants} />
          <Stat label="Открытий всего" value={a.stats.opens} />
          <Stat label="Билетов выдано" value={a.stats.ticketsTotal} />
        </div>
      )}

      <UiCard as="section" className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Сезон {year}</h2>
          {s && <UiBadge tone={s.isEnabled ? 'ok' : 'muted'}>{s.isEnabled ? 'Включён' : 'Выключен'}</UiBadge>}
        </div>
        <UiActionForm action={saveSeasonAction} submitLabel="Сохранить сезон" fieldLabels={{ startsOn: 'Старт', requiredChats: 'Каналы' }}>
          <div className="grid gap-3 md:grid-cols-3">
            <UiInput id="s-year" label="Год" name="year" type="number" min={2024} max={2100} defaultValue={year} />
            <UiInput id="s-title" label="Название" name="title" maxLength={80} defaultValue={s?.title ?? 'Новогодний адвент'} />
            <UiInput id="s-start" label="Первый день (МСК)" name="startsOn" type="date" defaultValue={s?.startsOn ?? `${year}-12-05`} />
            <UiInput id="s-days" label="Дней" name="daysCount" type="number" min={1} max={31} defaultValue={s?.daysCount ?? 27} hint="5–31 декабря = 27" />
            <UiInput id="s-catch" label="Можно догнать, дней" name="catchUpDays" type="number" min={0} max={31} defaultValue={s?.catchUpDays ?? 0} hint="0 — только сегодняшний ящик" />
            <UiInput id="s-fat" label="Окно для особых дней, дней" name="fatWindowDays" type="number" min={1} max={60} defaultValue={s?.fatWindowDays ?? 14} hint="Матч должен быть сыгран за этот срок" />
            <UiInput id="s-win" label="Победителей розыгрыша" name="drawWinnersCount" type="number" min={1} max={100} defaultValue={s?.drawWinnersCount ?? 3} />
          </div>
          <UiTextarea
            id="s-chats"
            label="Обязательные подписки (до 5)"
            name="requiredChats"
            rows={3}
            defaultValue={(s?.requiredChats ?? []).map((c) => `${c.chat_id} | ${c.title} | ${c.url}`).join('\n')}
            placeholder="-1001234567890 | Nevermore | https://t.me/nevermore"
            hint="По одному в строке: id канала | название | ссылка. Бот должен быть администратором канала, иначе Telegram не даст проверить подписку."
          />
          <UiCheckbox id="s-on" name="isEnabled" label="Включить сезон" hint="Иконка на сайте появится за неделю до старта. Одновременно может идти только один сезон." defaultChecked={s?.isEnabled ?? false} />
        </UiActionForm>
      </UiCard>

      {s && (
        <>
          <UiCard as="section" className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Дни</h2>
              <span className="text-sm text-muted">Награды неоткрытых дней участникам не показываются</span>
            </div>
            <UiActionForm action={fillDaysAction} submitLabel="Заполнить все дни" variant="ghost" className="flex flex-wrap items-end gap-3" confirmLabel="Перезаписать очки и билеты всех дней">
              <input type="hidden" name="seasonId" value={s.id} />
              <UiInput id="fill-p" label="Очки за день" name="points" type="number" min={0} max={100000} defaultValue={10} className="w-36" />
              <UiInput id="fill-t" label="Билеты за день" name="tickets" type="number" min={0} max={1000} defaultValue={1} className="w-36" />
            </UiActionForm>
            <ol className="space-y-2">
              {a.days.map((d) => (
                <DayRow key={d.dayNumber} d={d} seasonId={s.id} badges={badgeOptions} pools={poolOptions} today={a.today} />
              ))}
            </ol>
          </UiCard>

          <div className="grid gap-6 lg:grid-cols-2">
            <UiCard as="section" className="space-y-4 p-5">
              <h2 className="text-lg font-bold">Промокоды</h2>
              {a.pools.length === 0 ? (
                <p className="text-sm text-muted">Пулов нет. Создайте пул, добавьте коды и выберите пул у нужного дня.</p>
              ) : (
                <ul className="space-y-3">
                  {a.pools.map((p) => (
                    <li key={p.id} className="space-y-2 rounded-2xl border border-line p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{p.title}</span>
                        <UiBadge tone={p.free === 0 ? 'danger' : p.free < 10 ? 'warn' : 'ok'}>
                          свободно {p.free} из {p.total}
                        </UiBadge>
                      </div>
                      <details>
                        <summary className="cursor-pointer text-sm text-accent-text">Добавить коды</summary>
                        <div className="pt-2">
                          <UiActionForm action={addCodesAction} submitLabel="Добавить" resetOnSuccess fieldLabels={{ codes: 'Коды' }}>
                            <input type="hidden" name="poolId" value={p.id} />
                            <UiTextarea id={`codes-${p.id}`} label="Коды, по одному в строке" name="codes" rows={5} hint="Повторы пропускаются. Коды видит только тот, кому они выпали." />
                          </UiActionForm>
                        </div>
                      </details>
                      {p.total - p.free === 0 && (
                        <UiActionForm action={deletePoolAction} submitLabel="Удалить пул" variant="subtle" confirmLabel="Удалить пул с кодами">
                          <input type="hidden" name="id" value={p.id} />
                        </UiActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <UiActionForm action={createPoolAction} submitLabel="Создать пул" variant="ghost" resetOnSuccess className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="seasonId" value={s.id} />
                <UiInput id="pool-title" label="Название пула" name="title" maxLength={60} placeholder="60 UC" className="flex-1" />
              </UiActionForm>
            </UiCard>

            <UiCard as="section" className="space-y-4 p-5">
              <h2 className="text-lg font-bold">Значки</h2>
              {a.badges.length > 0 && (
                <ul className="space-y-2">
                  {a.badges.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-lg">{b.emoji}</span>
                      <span className="font-semibold">{b.title}</span>
                      <code className="text-xs text-muted">{b.code}</code>
                      <span className="ml-auto text-muted">у {b.holders}</span>
                      {b.holders === 0 && (
                        <UiActionForm action={deleteBadgeAction} submitLabel="Удалить" variant="subtle" confirmLabel="Удалить значок" className="w-full sm:w-auto">
                          <input type="hidden" name="id" value={b.id} />
                        </UiActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <UiActionForm action={createBadgeAction} submitLabel="Создать значок" variant="ghost" resetOnSuccess fieldLabels={{ code: 'Код', title: 'Название', emoji: 'Эмодзи' }}>
                <div className="grid grid-cols-[5rem_1fr] gap-3">
                  <UiInput id="badge-emoji" label="Эмодзи" name="emoji" maxLength={16} defaultValue="❄️" />
                  <UiInput id="badge-title" label="Название" name="title" maxLength={60} placeholder="Снежный стрелок" />
                </div>
                <UiInput id="badge-code" label="Код (латиницей)" name="code" maxLength={40} placeholder="snow-sniper" />
              </UiActionForm>
            </UiCard>
          </div>

          <UiCard as="section" className="space-y-4 p-5">
            <h2 className="text-lg font-bold">Розыгрыш</h2>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>До старта зафиксируйте случайное число: участники увидят только его отпечаток.</li>
              <li>В последний день проведите розыгрыш: победители выбираются по билетам, число раскрывается — результат может проверить любой.</li>
              <li>Отправьте поздравления: бот напишет победителям в личку.</li>
            </ol>
            {s.seedHash ? (
              <p className="text-sm">
                Отпечаток: <code className="break-all text-xs text-hi">{s.seedHash}</code>
              </p>
            ) : (
              <UiActionForm action={commitSeedAction} submitLabel="Зафиксировать случайное число" confirmLabel="Зафиксировать (изменить будет нельзя)">
                <input type="hidden" name="id" value={s.id} />
              </UiActionForm>
            )}
            {s.seedHash && !s.drawnAt && (
              <UiActionForm action={performDrawAction} submitLabel="Провести розыгрыш" confirmLabel={`Провести (${a.stats.ticketsTotal} билетов)`}>
                <input type="hidden" name="id" value={s.id} />
                {!ended && <p className="text-xs text-warn">Кнопка сработает в последний день адвента (день {s.daysCount}).</p>}
              </UiActionForm>
            )}
            {s.drawnAt && (
              <div className="space-y-3 border-t border-line pt-3">
                <p className="text-sm text-muted">Проведён {formatDateTime(s.drawnAt)}</p>
                <ol className="space-y-1 text-sm">
                  {a.winners.map((w) => (
                    <li key={w.code} className="flex flex-wrap gap-3">
                      <b>{w.place} место</b>
                      <span>{w.name ?? 'Без имени'}</span>
                      {w.username ? <span className="text-hi">@{w.username}</span> : <span className="text-muted">ID {w.telegramUserId}</span>}
                      <span className="text-muted">🎟 {w.tickets}</span>
                    </li>
                  ))}
                </ol>
                <UiActionForm action={notifyWinnersAction} submitLabel="Поздравить победителей в боте" variant="ghost">
                  <input type="hidden" name="id" value={s.id} />
                </UiActionForm>
              </div>
            )}
          </UiCard>
        </>
      )}
    </div>
  );
}
