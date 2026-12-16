/**
 * Разбор команды из сообщения: «/teamlist@echoproofs_bot аргументы». Команда, адресованная
 * другому боту, игнорируется. Аргументы — через пробелы и переводы строк, без пустых.
 */
export type ParsedCommand = { name: string; args: string[] };

const COMMAND = /^\/([a-z0-9_]{1,32})(?:@([a-z0-9_]{3,64}))?(?=\s|$)/i;

export function parseCommand(text: string | undefined, botUsername: string): ParsedCommand | null {
  if (!text || !text.startsWith('/') || text.length > 4096) return null;
  const m = text.match(COMMAND);
  if (!m) return null;
  const target = m[2];
  if (target && target.toLowerCase() !== botUsername.toLowerCase()) return null;
  const rest = text.slice(m[0].length).replace(/[​-‍﻿]/g, '');
  const args = rest
    .split(/\s+/)
    .map((a) => a.trim())
    .filter(Boolean)
    .slice(0, 20);
  return { name: (m[1] as string).toLowerCase(), args };
}
