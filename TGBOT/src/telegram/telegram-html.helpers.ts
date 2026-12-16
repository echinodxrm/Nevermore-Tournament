/**
 * SEC-13. Весь пользовательский текст в сообщениях бота экранируется (parse_mode HTML).
 * Telegram требует экранировать только &, < и > (кавычки — внутри атрибутов, которых мы не строим).
 */
export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function bold(value: string): string {
  return `<b>${escapeHtml(value)}</b>`;
}

/** Моноширинный текст: копируется одним касанием в клиентах Telegram. */
export function code(value: string): string {
  return `<code>${escapeHtml(value)}</code>`;
}

/** Блок моноширинного текста с переносами строк (образец сообщения). */
export function pre(value: string): string {
  return `<pre>${escapeHtml(value)}</pre>`;
}

export const TELEGRAM_TEXT_LIMIT = 4096;

/** Обрезка по строкам, чтобы не разрезать HTML-тег посередине. */
export function fitLines(lines: readonly string[], limit = TELEGRAM_TEXT_LIMIT - 96): { text: string; dropped: number } {
  const out: string[] = [];
  let length = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as string;
    if (length + line.length + 1 > limit) return { text: out.join('\n'), dropped: lines.length - i };
    out.push(line);
    length += line.length + 1;
  }
  return { text: out.join('\n'), dropped: 0 };
}
