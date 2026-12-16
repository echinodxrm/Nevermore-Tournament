/** Чистые помощники ежедневного бэкапа (покрыты тестами). */

/** Дата по Москве «YYYY-MM-DD» и час. */
export function mskNow(now: Date): { day: string; hour: number } {
  const msk = new Date(now.getTime() + 3 * 3_600_000);
  return { day: msk.toISOString().slice(0, 10), hour: msk.getUTCHours() };
}

/** Пора ли делать бэкап: наступил час запуска, а сегодня (по МСК) удачного ещё не было. */
export function backupDue(now: Date, hourMsk: number, lastOkAt: string | null): boolean {
  const { day, hour } = mskNow(now);
  if (hour < hourMsk) return false;
  if (!lastOkAt) return true;
  return mskNow(new Date(lastOkAt)).day !== day;
}

export function backupFileName(now: Date): string {
  const msk = new Date(now.getTime() + 3 * 3_600_000).toISOString();
  return `nevermore-backup-${msk.slice(0, 10)}_${msk.slice(11, 13)}${msk.slice(14, 16)}.json.gz`;
}

const OWN_FILE = /^nevermore-backup-\d{4}-\d{2}-\d{2}_\d{4}\.json\.gz$/;

/** Какие старые файлы в папке удалить: только наши бэкапы, старше keepDays. */
export function filesToPrune(names: readonly string[], now: Date, keepDays: number): string[] {
  const border = new Date(now.getTime() - keepDays * 86_400_000).toISOString().slice(0, 10);
  return names.filter((n) => OWN_FILE.test(n) && n.slice(17, 27) < border);
}

export function parseIdList(raw: string | undefined): number[] {
  if (!raw) return [];
  return [...new Set(raw.split(',').map((s) => Number(s.trim())).filter((n) => Number.isSafeInteger(n) && n > 0))];
}

export function humanBytes(n: number): string {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`;
}
