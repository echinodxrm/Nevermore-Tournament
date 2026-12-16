/**
 * Шаблоны времени групп. Чистый модуль без алиасов — покрыт unit-тестами.
 * Время шаблона — московское (UTC+3, без перехода на летнее время), как и все поля «МСК» панели.
 */

export type ScheduleTemplate = {
  /** Встроенные: `qual-evening` и т. п.; свои: uuid из таблицы schedule_templates. */
  id: string;
  name: string;
  /** «18:00» по МСК */
  startTime: string;
  gamesCount: number;
  gameMinutes: number;
  breakMinutes: number;
  builtIn: boolean;
};

/** Обычное расписание PUBG Mobile-турниров: игра 30 минут, перерыв 10. */
export const BUILT_IN_SCHEDULES: readonly ScheduleTemplate[] = [
  { id: 'qual-evening', name: 'Квалификация · вечер', startTime: '18:00', gamesCount: 4, gameMinutes: 30, breakMinutes: 10, builtIn: true },
  { id: 'qual-night', name: 'Квалификация · ночь', startTime: '21:00', gamesCount: 4, gameMinutes: 30, breakMinutes: 10, builtIn: true },
  { id: 'final-evening', name: 'Финал · вечер', startTime: '17:00', gamesCount: 5, gameMinutes: 30, breakMinutes: 10, builtIn: true },
  { id: 'final-night', name: 'Финал · ночь', startTime: '21:00', gamesCount: 5, gameMinutes: 30, breakMinutes: 10, builtIn: true },
];

/** Пары «вечер + ночь» для пакетного создания: две группы в день. */
export const BUILT_IN_PAIRS: ReadonlyArray<{ id: string; name: string; templates: readonly [string, string] }> = [
  { id: 'qual', name: 'Квалификация: вечер и ночь каждый день', templates: ['qual-evening', 'qual-night'] },
  { id: 'final', name: 'Финал: вечер и ночь каждый день', templates: ['final-evening', 'final-night'] },
];

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MSK_OFFSET_MS = 3 * 3600_000;

export function isValidStartTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function intervalMinutes(t: Pick<ScheduleTemplate, 'gameMinutes' | 'breakMinutes'>): number {
  return t.gameMinutes + t.breakMinutes;
}

function minutesOf(hhmm: string): number {
  const m = TIME_RE.exec(hhmm);
  if (!m) throw new Error(`invalid time ${hhmm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

function hhmm(totalMinutes: number): string {
  const day = ((totalMinutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(day / 60)).padStart(2, '0')}:${String(day % 60).padStart(2, '0')}`;
}

/** Игры шаблона: [{ start: '18:00', end: '18:30' }, …]; через полночь время идёт по кругу. */
export function templateGames(t: Pick<ScheduleTemplate, 'startTime' | 'gamesCount' | 'gameMinutes' | 'breakMinutes'>): Array<{ start: string; end: string }> {
  const first = minutesOf(t.startTime);
  const step = intervalMinutes(t);
  return Array.from({ length: t.gamesCount }, (_, i) => {
    const start = first + i * step;
    return { start: hhmm(start), end: hhmm(start + t.gameMinutes) };
  });
}

/** «18:00–20:30 · 4 игры по 30 мин, перерыв 10». */
export function templateSummary(t: Pick<ScheduleTemplate, 'startTime' | 'gamesCount' | 'gameMinutes' | 'breakMinutes'>): string {
  const games = templateGames(t);
  const last = games[games.length - 1];
  const word = t.gamesCount % 10 === 1 && t.gamesCount % 100 !== 11 ? 'игра' : [2, 3, 4].includes(t.gamesCount % 10) && ![12, 13, 14].includes(t.gamesCount % 100) ? 'игры' : 'игр';
  const pause = t.breakMinutes > 0 ? `, перерыв ${t.breakMinutes}` : ', без перерыва';
  return `${t.startTime}–${last?.end ?? t.startTime} · ${t.gamesCount} ${word} по ${t.gameMinutes} мин${pause}`;
}

/** Дата «2026-12-05» + время «18:00» по МСК → ISO UTC. null — неверный ввод. */
export function mskStartIso(date: string, time: string): string | null {
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) return null;
  const d = new Date(`${date}T${time}:00+03:00`);
  if (Number.isNaN(d.getTime())) return null;
  // Отсекаем «2026-02-31»: Date перекатывает такие даты на следующий месяц
  const back = new Date(d.getTime() + MSK_OFFSET_MS).toISOString().slice(0, 10);
  return back === date ? d.toISOString() : null;
}

/** «2026-12-05» + n дней (по МСК-календарю). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00+03:00`);
  return new Date(d.getTime() + days * 86_400_000 + MSK_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Пакетное расписание: i-я группа → дата и шаблон.
 * perSlot групп играют одновременно (несколько лобби), слоты идут по шаблонам по кругу, затем — следующий день.
 */
export function bulkPlan(
  count: number,
  firstDate: string,
  templates: readonly ScheduleTemplate[],
  perSlot: number,
): Array<{ startsAt: string; template: ScheduleTemplate }> | null {
  if (templates.length === 0 || perSlot < 1 || !DATE_RE.test(firstDate)) return null;
  const plan: Array<{ startsAt: string; template: ScheduleTemplate }> = [];
  for (let i = 0; i < count; i += 1) {
    const slot = Math.floor(i / perSlot);
    const template = templates[slot % templates.length]!;
    const day = Math.floor(slot / templates.length);
    const startsAt = mskStartIso(addDays(firstDate, day), template.startTime);
    if (!startsAt) return null;
    plan.push({ startsAt, template });
  }
  return plan;
}

/** Все шаблоны одного набора должны давать одинаковое число игр и интервал — они общие для стадии. */
export function compatible(templates: readonly ScheduleTemplate[]): boolean {
  const [first, ...rest] = templates;
  if (!first) return false;
  return rest.every((t) => t.gamesCount === first.gamesCount && t.gameMinutes === first.gameMinutes && t.breakMinutes === first.breakMinutes);
}

/** «05/12 · 18:00–20:30»: от старта первой игры до конца последней (если длительность известна). */
export function groupTimeRange(
  startsAtIso: string | null,
  stage: { gamesCount: number; gameIntervalMinutes: number; gameMinutes: number | null },
  timeZone = 'Europe/Moscow',
): string | null {
  if (!startsAtIso) return null;
  const start = new Date(startsAtIso);
  const day = start.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone }).replace('.', '/');
  const fmt = (d: Date) => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone });
  if (!stage.gameMinutes) return `${day} · ${fmt(start)}`;
  const end = new Date(start.getTime() + ((stage.gamesCount - 1) * stage.gameIntervalMinutes + stage.gameMinutes) * 60_000);
  return `${day} · ${fmt(start)}–${fmt(end)}`;
}

/** «18:00–18:30» для игры группы, если у стадии задана длительность игры. */
export function gameRange(startsAtIso: string | null, gameMinutes: number | null, timeZone = 'Europe/Moscow'): string | null {
  if (!startsAtIso) return null;
  const fmt = (d: Date) => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone });
  const start = new Date(startsAtIso);
  if (!gameMinutes) return fmt(start);
  return `${fmt(start)}–${fmt(new Date(start.getTime() + gameMinutes * 60_000))}`;
}
