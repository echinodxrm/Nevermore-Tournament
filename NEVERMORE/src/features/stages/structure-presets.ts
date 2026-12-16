/**
 * «Мастер структуры»: готовые форматы турнира (квалификация → … → финал) и расчёт потока команд.
 * Чистый модуль без импортов — его используют и форма в браузере, и сервер; покрыт unit-тестами.
 */

export type StructureRow = {
  name: string;
  groups: number;
  capacity: number;
  /** Сколько команд из каждой группы проходит в следующую стадию; у последней — null. */
  advancePerGroup: number | null;
  /** Значение поля «Расписание»: `pair:qual`, `tpl:final-evening`… */
  schedule: string;
  /** Групп в одно время (параллельные лобби). */
  perSlot: number;
};

export type StructurePreset = { id: string; name: string; hint: string; rows: StructureRow[] };

const Q = (groups: number, advance: number): StructureRow => ({
  name: 'QUALIFICATIONS',
  groups,
  capacity: 18,
  advancePerGroup: advance,
  schedule: 'pair:qual',
  perSlot: 1,
});
const MID = (name: string, groups: number, advance: number): StructureRow => ({ name, groups, capacity: 18, advancePerGroup: advance, schedule: 'pair:qual', perSlot: 1 });
const FINAL: StructureRow = { name: 'FINAL', groups: 1, capacity: 18, advancePerGroup: null, schedule: 'tpl:final-evening', perSlot: 1 };

export const STRUCTURE_PRESETS: readonly StructurePreset[] = [
  {
    id: 'q-sf-f',
    name: 'Квалификация → Полуфинал → Финал',
    hint: '12 групп, топ-3 → 2 полуфинала, топ-9 → финал на 18 команд',
    rows: [Q(12, 3), MID('SEMI-FINAL', 2, 9), FINAL],
  },
  {
    id: 'q-f',
    name: 'Квалификация → Финал',
    hint: '6 групп, топ-3 → финал на 18 команд',
    rows: [Q(6, 3), FINAL],
  },
  {
    id: 'q-qf-sf-f',
    name: 'Квалификация → 1/4 → 1/2 → Финал',
    hint: '24 группы, топ-3 → 4 четвертьфинала, топ-9 → 2 полуфинала, топ-9 → финал',
    rows: [Q(24, 3), MID('1/4', 4, 9), MID('1/2', 2, 9), FINAL],
  },
  {
    id: 'f',
    name: 'Только финал',
    hint: 'Одна группа, 5 игр',
    rows: [FINAL],
  },
];

export const MAX_STRUCTURE_STAGES = 6;

export type StageFlow = {
  /** Команд приходит в стадию (у первой — сколько мест всего). */
  incoming: number;
  seats: number;
  /** Команд уходит дальше. */
  outgoing: number | null;
  /** Предупреждение для этой стадии (не блокирует создание). */
  warning: string | null;
  /** Дней на стадию по расписанию. */
  days: number;
  /** Смещение первого дня от начала турнира. */
  dayOffset: number;
};

/** Групп за один день по выбранному расписанию: пара «вечер + ночь» — два слота. */
export function slotsPerDay(schedule: string): number {
  return schedule.startsWith('pair:') ? 2 : 1;
}

export function stageDays(row: Pick<StructureRow, 'groups' | 'perSlot' | 'schedule'>): number {
  const slots = Math.ceil(row.groups / Math.max(1, row.perSlot));
  return Math.max(1, Math.ceil(slots / slotsPerDay(row.schedule)));
}

/**
 * Поток команд по стадиям: сколько проходит дальше и хватает ли мест.
 * Стадии идут друг за другом, каждая — со следующего дня после предыдущей.
 */
export function structureFlow(rows: readonly StructureRow[]): StageFlow[] {
  const out: StageFlow[] = [];
  let incoming = 0;
  let dayOffset = 0;
  rows.forEach((row, i) => {
    const seats = row.groups * row.capacity;
    const isFirst = i === 0;
    const isLast = i === rows.length - 1;
    const arriving = isFirst ? seats : incoming;
    const outgoing = isLast || row.advancePerGroup === null ? null : row.groups * row.advancePerGroup;
    let warning: string | null = null;
    if (!isFirst && arriving > seats) warning = `Проходят ${arriving}, а мест ${seats} — добавьте групп ниже или уменьшите «Проходят дальше»`;
    else if (!isFirst && arriving < seats) warning = `Проходят ${arriving} из ${seats} мест — свободные места добавите вручную или из резерва`;
    if (!isLast && row.advancePerGroup !== null && row.advancePerGroup > row.capacity) warning = 'Проходят больше команд, чем мест в группе';
    const days = stageDays(row);
    out.push({ incoming: arriving, seats, outgoing, warning, days, dayOffset });
    dayOffset += days;
    incoming = outgoing ?? 0;
  });
  return out;
}

/** Сколько групп нужно следующей стадии, чтобы вместить всех прошедших. */
export function suggestGroups(incoming: number, capacity: number): number {
  return Math.max(1, Math.ceil(incoming / Math.max(1, capacity)));
}

/** Имена групп стадии: одна группа — по названию стадии, иначе «Группа A, B…». */
export function structureGroupName(stageName: string, groups: number, index: number): string {
  if (groups === 1) return stageName.slice(0, 40);
  let n = index;
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Группа ${letters}`;
}
