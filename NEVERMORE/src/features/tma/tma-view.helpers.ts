/** Чистые помощники отображения Mini App (покрыты unit-тестами). */

export type SlotPips = { mode: 'pips'; cells: boolean[]; overflow: number } | { mode: 'bar'; percent: number; overflow: number };

/** Слоты группы: до 25 мест — клетками, больше — полосой. Перевес (19/18) — отдельно. */
export function slotPips(filled: number, capacity: number): SlotPips {
  const cap = Math.max(1, capacity);
  const inside = Math.min(Math.max(0, filled), cap);
  const overflow = Math.max(0, filled - cap);
  if (cap <= 25) return { mode: 'pips', cells: Array.from({ length: cap }, (_, i) => i < inside), overflow };
  return { mode: 'bar', percent: Math.round((inside / cap) * 100), overflow };
}

/** «через 2 ч 15 мин» / «через 3 дн» / «истёк». */
export function untilText(deadline: string | null, now: Date = new Date()): string | null {
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - now.getTime();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return 'срок истёк';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `через ${Math.max(1, minutes)} мин`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `через ${hours} ч ${minutes % 60} мин` : `через ${hours} ч`;
  return `через ${Math.floor(hours / 24)} дн`;
}

export function formatWhen(iso: string | null, timeZone?: string): string {
  if (!iso) return 'время уточняется';
  const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', ...(timeZone ? { timeZone } : {}) };
  return new Date(iso).toLocaleString('ru-RU', opts).replace(',', ' ·');
}

export type RegistrationTone = 'ok' | 'warn' | 'muted';

export function registrationStatus(status: 'admitted' | 'registered' | 'reserve', reserveOrder: number | null): { label: string; tone: RegistrationTone } {
  if (status === 'registered') return { label: 'Зарегистрирована', tone: 'ok' };
  if (status === 'reserve') return { label: reserveOrder ? `Резерв · №${reserveOrder}` : 'Резерв', tone: 'muted' };
  return { label: 'Выберите группу', tone: 'warn' };
}
