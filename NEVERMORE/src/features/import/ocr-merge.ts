/**
 * Сведение двух независимых проходов распознавания скриншота (SEC-12, C.3).
 * Совпадение двух проходов не гарантирует точность — это лишь фильтр очевидных ошибок:
 * всё, что разошлось или не прошло проверку на здравый смысл, помечается «проверьте».
 * Чистый модуль: тесты без сборки.
 */

export type OcrRow = { team: string; place: number | null; kills: number | null };
export type MergedOcrRow = { label: string; place: number | null; kills: number | null; disputed: boolean; reason: string | null };

const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function mergeOcrPasses(a: readonly OcrRow[], b: readonly OcrRow[], opts: { maxKills: number; maxPlace: number }): MergedOcrRow[] {
  const byKey = new Map<string, OcrRow>();
  for (const r of b) if (!byKey.has(key(r.team))) byKey.set(key(r.team), r);
  const used = new Set<string>();
  const out: MergedOcrRow[] = [];
  for (const r of a) {
    const k = key(r.team);
    if (!k || used.has(k)) continue;
    used.add(k);
    const other = byKey.get(k);
    const reasons: string[] = [];
    if (!other) reasons.push('второй проход не нашёл команду');
    else {
      if (other.place !== r.place) reasons.push(`место: ${r.place ?? '—'} или ${other.place ?? '—'}`);
      if (other.kills !== r.kills) reasons.push(`киллы: ${r.kills ?? '—'} или ${other.kills ?? '—'}`);
    }
    out.push({ label: r.team.trim(), place: r.place, kills: r.kills, disputed: reasons.length > 0, reason: reasons.join('; ') || null });
  }
  for (const r of b) {
    const k = key(r.team);
    if (!k || used.has(k)) continue;
    used.add(k);
    out.push({ label: r.team.trim(), place: r.place, kills: r.kills, disputed: true, reason: 'первый проход не нашёл команду' });
  }
  // Проверки на здравый смысл: уникальность мест, диапазоны
  const placeCount = new Map<number, number>();
  for (const r of out) if (r.place !== null) placeCount.set(r.place, (placeCount.get(r.place) ?? 0) + 1);
  for (const r of out) {
    const extra: string[] = [];
    if (r.place === null) extra.push('место не распознано');
    else if (r.place < 1 || r.place > opts.maxPlace) extra.push(`место ${r.place} вне 1–${opts.maxPlace}`);
    else if ((placeCount.get(r.place) ?? 0) > 1) extra.push(`место ${r.place} у нескольких команд`);
    if (r.kills === null) extra.push('киллы не распознаны');
    else if (r.kills < 0 || r.kills > opts.maxKills) extra.push(`киллы ${r.kills} вне 0–${opts.maxKills}`);
    if (extra.length) {
      r.disputed = true;
      r.reason = [r.reason, ...extra].filter(Boolean).join('; ');
    }
  }
  return out.sort((x, y) => (x.place ?? 999) - (y.place ?? 999));
}
