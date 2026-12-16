/**
 * Поиск для палитры команд панели (Ctrl+K). Чистые функции — покрыты тестами.
 * Все слова запроса должны встретиться в названии или подписи (порядок не важен, ё = е,
 * раскладка не угадывается). Выше — совпадение с началом названия, затем разделы, турниры, группы.
 */
export type CommandKind = 'section' | 'tournament' | 'group' | 'action';
export type CommandItem = { id: string; kind: CommandKind; label: string; sub: string | null; href: string };

const ORDER: Record<CommandKind, number> = { action: 0, section: 1, tournament: 2, group: 3 };

export function normalizeQuery(v: string): string {
  return v.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

export function searchCommands(items: readonly CommandItem[], query: string, limit = 40): CommandItem[] {
  const q = normalizeQuery(query);
  if (!q) return items.filter((i) => i.kind !== 'group').slice(0, limit);
  const words = q.split(' ');
  const scored: Array<{ item: CommandItem; score: number }> = [];
  for (const item of items) {
    const label = normalizeQuery(item.label);
    const hay = `${label} ${normalizeQuery(item.sub ?? '')}`;
    if (!words.every((w) => hay.includes(w))) continue;
    let score = ORDER[item.kind] * 10;
    if (label.startsWith(words[0] ?? '')) score -= 50;
    else if (label.includes(` ${words[0]}`)) score -= 25;
    scored.push({ item, score });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.item.label.localeCompare(b.item.label, 'ru'))
    .slice(0, limit)
    .map((s) => s.item);
}

export const KIND_LABEL: Record<CommandKind, string> = { action: 'Действие', section: 'Раздел', tournament: 'Турнир', group: 'Группа' };
