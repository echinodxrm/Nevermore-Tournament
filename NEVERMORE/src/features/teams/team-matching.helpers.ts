/**
 * Нечёткое сопоставление названий команд (5D): поиск дублей в библиотеке, а на этапе 5 —
 * сопоставление строк Excel и скриншотов с базой. Модуль работает с УЖЕ нормализованными
 * строками (normalizeName из lib/slug.helpers), поэтому не зависит от Next и Supabase.
 */

/** Расстояние Левенштейна с ранним выходом, если оно заведомо больше limit. */
export function levenshtein(a: string, b: string, limit = Number.POSITIVE_INFINITY): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
      cur.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length] as number;
}

/** Похожесть 0..1 по редакционному расстоянию и по набору слов (порядок слов не важен). */
export function nameSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  const editRatio = 1 - levenshtein(a, b) / maxLen;
  const sortTokens = (s: string) => s.split(' ').filter(Boolean).sort().join(' ');
  const ta = sortTokens(a);
  const tb = sortTokens(b);
  const tokenRatio = ta === tb ? 1 : 1 - levenshtein(ta, tb) / Math.max(ta.length, tb.length);
  const compactA = a.replace(/ /g, '');
  const compactB = b.replace(/ /g, '');
  const compactRatio = compactA === compactB ? 1 : 0;
  return Math.max(editRatio, tokenRatio, compactRatio);
}

export type TeamCandidate = {
  id: string;
  name: string;
  tag: string;
  nameNormalized: string;
  tagNormalized: string;
  aliasesNormalized: readonly string[];
};

export type DuplicateReason = 'same_name' | 'similar_name' | 'same_tag' | 'alias';
export type DuplicateMatch = { candidate: TeamCandidate; reason: DuplicateReason; score: number };

export const DUPLICATE_THRESHOLD = 0.8;

/**
 * Кандидаты в дубли для новой/изменённой команды. Совпадение названия блокирует сохранение
 * (уникальность в БД), остальное — предупреждения с возможностью сохранить.
 */
export function findDuplicateCandidates(
  input: { nameNormalized: string; tagNormalized: string; aliasesNormalized?: readonly string[]; excludeId?: string },
  candidates: readonly TeamCandidate[],
  threshold = DUPLICATE_THRESHOLD,
): DuplicateMatch[] {
  const out: DuplicateMatch[] = [];
  const inputAliases = input.aliasesNormalized ?? [];
  for (const c of candidates) {
    if (c.id === input.excludeId) continue;
    if (c.nameNormalized === input.nameNormalized) {
      out.push({ candidate: c, reason: 'same_name', score: 1 });
      continue;
    }
    const aliasHit =
      c.aliasesNormalized.includes(input.nameNormalized) ||
      inputAliases.includes(c.nameNormalized) ||
      inputAliases.some((a) => c.aliasesNormalized.includes(a));
    if (aliasHit) {
      out.push({ candidate: c, reason: 'alias', score: 0.95 });
      continue;
    }
    const score = nameSimilarity(input.nameNormalized, c.nameNormalized);
    if (score >= threshold) {
      out.push({ candidate: c, reason: 'similar_name', score });
      continue;
    }
    if (input.tagNormalized && c.tagNormalized === input.tagNormalized) out.push({ candidate: c, reason: 'same_tag', score: 0.7 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 10);
}

/**
 * Сопоставление «сырой» подписи (Excel, скриншот: «[TAG] NAME», «NAME», «TAG») с командой.
 * Возвращает лучший вариант и признак уверенности; спорные случаи решает человек.
 */
export function matchTeamLabel(
  label: { full: string; tag?: string | null; name?: string | null },
  candidates: readonly TeamCandidate[],
): { candidate: TeamCandidate; score: number; confident: boolean } | null {
  let best: { candidate: TeamCandidate; score: number } | null = null;
  for (const c of candidates) {
    let score = 0;
    if (label.tag && c.tagNormalized === label.tag) score = Math.max(score, 0.9);
    const names = [c.nameNormalized, ...c.aliasesNormalized];
    for (const n of names) {
      if (label.name) score = Math.max(score, nameSimilarity(label.name, n));
      score = Math.max(score, nameSimilarity(label.full, n));
    }
    if (label.tag && c.tagNormalized === label.tag && label.name && nameSimilarity(label.name, c.nameNormalized) >= 0.6) score = 1;
    if (!best || score > best.score) best = { candidate: c, score };
  }
  const chosen = best;
  if (!chosen || chosen.score < 0.6) return null;
  // Уверенно — только если лучший заметно опережает второго
  const runnerUp = candidates
    .filter((c) => c.id !== chosen.candidate.id)
    .reduce((m, c) => Math.max(m, ...[c.nameNormalized, ...c.aliasesNormalized].map((n) => nameSimilarity(label.full, n))), 0);
  return { ...chosen, confident: chosen.score >= 0.9 && chosen.score - runnerUp >= 0.1 };
}

/** «[NAVI] Natus Vincere» → тег и название; без скобок — всё в названии. */
export function splitTagAndName(raw: string): { tag: string | null; name: string } {
  const m = raw.trim().match(/^[[(]\s*([^\])]{1,12})\s*[\])]\s*(.+)$/u);
  if (m) return { tag: (m[1] as string).trim(), name: (m[2] as string).trim() };
  return { tag: null, name: raw.trim() };
}

/** Алиасы из текстового поля: через запятую или с новой строки, без повторов (по нормализованной форме). */
export function parseAliasList(input: string, normalize: (s: string) => string, max = 20): { ok: true; value: string[] } | { ok: false; error: string } {
  const parts = input
    .split(/[,\n]/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    if (p.length > 48) return { ok: false, error: `Алиас «${p.slice(0, 20)}…» длиннее 48 символов` };
    const key = normalize(p);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  if (out.length > max) return { ok: false, error: `Не больше ${max} алиасов` };
  return { ok: true, value: out };
}
