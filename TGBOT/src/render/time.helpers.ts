/** Время в боте — всегда МСК (6). Все даты в БД — timestamptz (UTC). */
export const MSK = 'Europe/Moscow';

export function mskDayTime(iso: string | null): string {
  if (!iso) return 'время уточняется';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'время уточняется';
  const day = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: MSK }).replace('.', '/');
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: MSK });
  return `${day}, ${time} MSK`;
}

export function mskTime(date: Date): string {
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: MSK });
}
