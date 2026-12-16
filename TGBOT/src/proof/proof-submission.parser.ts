/**
 * Разбор заявки /proof (6.6):
 *   TEAM NAME
 *   @player1
 *   @player2 …
 * Устойчив к пробелам, пустым строкам, регистру, невидимым символам и нумерации («1. @nick»).
 * Ограничен по числу строк, убирает дубли, не принимает самого бота. Упоминание без @username
 * (text_mention) даёт игрока с известным ID. Первая строка может быть «Название | ТЕГ | @кеп» —
 * так команда регистрируется: тег и капитан запоминаются.
 */
export type ProofPlayer = { username: string | null; telegramUserId: number | null; label: string };
export type ParsedSubmission = { teamName: string; tag: string | null; captain: string | null; players: ProofPlayer[] };
export type ParseError = 'empty' | 'no_team' | 'no_players' | 'too_many' | 'too_long';

const INVISIBLE = /[​-‏‪-‮⁠-⁤﻿­]/g;
const USERNAME = /@([A-Za-z0-9_]{4,32})\b/;
const MAX_LINES = 20;

export function cleanLine(line: string): string {
  return line.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
}

export function parseSubmission(
  text: string | undefined,
  entities: ReadonlyArray<{ type: string; offset: number; length: number; user?: { id: number; first_name?: string; is_bot: boolean } }> | undefined,
  options: { botUsername: string; maxPlayers: number },
): { ok: true; value: ParsedSubmission } | { ok: false; error: ParseError } {
  if (!text || !text.trim()) return { ok: false, error: 'empty' };
  if (text.length > 2000) return { ok: false, error: 'too_long' };
  const rawLines = text.split(/\r?\n/);
  // Упоминания без username: строка → пользователь (по смещению в тексте)
  const mentionsByLine = new Map<number, { id: number; name: string }>();
  let cursor = 0;
  rawLines.forEach((line, i) => {
    const start = cursor;
    const end = cursor + line.length;
    for (const e of entities ?? []) {
      if (e.type === 'text_mention' && e.user && !e.user.is_bot && e.offset >= start && e.offset < end) {
        mentionsByLine.set(i, { id: e.user.id, name: (e.user.first_name ?? 'игрок').slice(0, 32) });
      }
    }
    cursor = end + 1;
  });
  const lines = rawLines.map(cleanLine);
  const nonEmpty = lines.map((l, i) => ({ l, i })).filter((x) => x.l.length > 0);
  if (nonEmpty.length > MAX_LINES) return { ok: false, error: 'too_long' };
  const first = nonEmpty[0];
  if (!first || mentionsByLine.has(first.i)) return { ok: false, error: 'no_team' };
  const header = parseTeamHeader(first.l);
  if (!header) return { ok: false, error: 'no_team' };
  const teamName = header.name;

  const seen = new Set<string>();
  const players: ProofPlayer[] = [];
  for (const { l, i } of nonEmpty.slice(1)) {
    const mention = mentionsByLine.get(i);
    if (mention) {
      const key = `id:${mention.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        players.push({ username: null, telegramUserId: mention.id, label: mention.name });
      }
      continue;
    }
    const m = USERNAME.exec(l);
    if (!m) continue;
    const username = m[1] as string;
    const key = `u:${username.toLowerCase()}`;
    if (username.toLowerCase() === options.botUsername.toLowerCase() || seen.has(key)) continue;
    seen.add(key);
    players.push({ username, telegramUserId: null, label: `@${username}` });
  }
  if (players.length === 0) return { ok: false, error: 'no_players' };
  if (players.length > options.maxPlayers) return { ok: false, error: 'too_many' };
  return { ok: true, value: { teamName, tag: header.tag, captain: header.captain, players } };
}

/** Ключ команды для ростера: команда из библиотеки — по id, иначе по нормализованному названию. */
const LOOKALIKE: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', '0': 'o', '1': 'i', '3': 'e', '$': 's', '@': 'a', '|': 'i',
};

/** Та же нормализация, что на сайте (NEVERMORE/src/lib/slug.helpers.ts → normalizeName). */
export function normalizeName(input: string): string {
  const base = input.normalize('NFKC').toLowerCase().replace(/[​-‍﻿]/g, '');
  let out = '';
  for (const ch of base) out += LOOKALIKE[ch] ?? ch;
  return out.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export function teamKey(teamId: string | null, teamName: string): string {
  return teamId ? `team:${teamId}` : `name:${normalizeName(teamName).slice(0, 70) || 'team'}`;
}

/**
 * Строка команды: «Название», «Название | ТЕГ», «Название | ТЕГ | @кеп». Без «|» строка
 * с @упоминанием — это игрок, а не команда (null).
 */
export function parseTeamHeader(line: string): { name: string; tag: string | null; captain: string | null } | null {
  const clean = cleanLine(line).replace(/^(команда|team)\s*[:\-–—]\s*/i, '');
  if (!clean.includes('|')) {
    if (USERNAME.test(clean)) return null;
    const name = clean.slice(0, 48).trim();
    return name ? { name, tag: null, captain: null } : null;
  }
  const parts = clean.split('|').map((p) => p.trim());
  const name = (parts[0] ?? '').slice(0, 48).trim();
  if (!name || USERNAME.test(name)) return null;
  let tag: string | null = null;
  let captain: string | null = null;
  for (const part of parts.slice(1)) {
    const m = /^@([A-Za-z0-9_]{4,32})$/.exec(part);
    if (m) captain = captain ?? (m[1] as string);
    else if (part && !tag) tag = part.replace(/^\[|\]$/g, '').slice(0, 12).trim() || null;
  }
  return { name, tag, captain };
}

/** Тег, если его не указали: инициалы слов («Vortex Crush» → VC) или первые 4 знака. */
export function deriveTag(name: string): string {
  const words = name.normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const raw = words.length >= 2 ? words.map((w) => [...w][0]).join('') : [...(words[0] ?? 'TEAM')].slice(0, 4).join('');
  return raw.toUpperCase().slice(0, 12) || 'TEAM';
}
