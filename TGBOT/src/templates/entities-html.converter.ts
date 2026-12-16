/**
 * Текст и entities сообщения Telegram → HTML для parse_mode HTML. Так организатор задаёт шаблон
 * прямо в Telegram (жирный, курсив, цитаты, ссылки, премиум-эмодзи), а бот хранит его как HTML.
 * Смещения entities — в UTF-16, как и индексы строк JS. Пересекающиеся (не вложенные) entities
 * закрываются и открываются заново, чтобы HTML оставался корректным.
 */
export type TgEntity = { type: string; offset: number; length: number; url?: string; custom_emoji_id?: string; language?: string };

const SIMPLE: Record<string, string> = {
  bold: 'b',
  italic: 'i',
  underline: 'u',
  strikethrough: 's',
  spoiler: 'tg-spoiler',
  code: 'code',
  pre: 'pre',
  blockquote: 'blockquote',
  expandable_blockquote: 'blockquote',
};

function escapeText(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(v: string): string {
  return escapeText(v).replace(/"/g, '&quot;');
}

type Tag = { open: string; close: string };

function tagFor(e: TgEntity): Tag | null {
  if (e.type === 'custom_emoji') {
    if (!e.custom_emoji_id || !/^\d{1,30}$/.test(e.custom_emoji_id)) return null;
    return { open: `<tg-emoji emoji-id="${e.custom_emoji_id}">`, close: '</tg-emoji>' };
  }
  if (e.type === 'text_link') {
    if (!e.url || !/^(https?:\/\/|tg:\/\/)/i.test(e.url) || e.url.length > 512) return null;
    return { open: `<a href="${escapeAttr(e.url)}">`, close: '</a>' };
  }
  if (e.type === 'expandable_blockquote') return { open: '<blockquote expandable>', close: '</blockquote>' };
  const name = SIMPLE[e.type];
  return name ? { open: `<${name}>`, close: `</${name}>` } : null;
}

export function entitiesToHtml(text: string, entities: readonly TgEntity[] | undefined): string {
  const list = (entities ?? [])
    .map((e) => ({ e, tag: tagFor(e) }))
    .filter((x): x is { e: TgEntity; tag: Tag } => x.tag !== null && x.e.length > 0 && x.e.offset >= 0 && x.e.offset + x.e.length <= text.length)
    .sort((a, b) => a.e.offset - b.e.offset || b.e.length - a.e.length)
    .map((x, order) => ({ ...x, order, end: x.e.offset + x.e.length }));

  // Позиции, где что-то открывается или закрывается
  const points = [...new Set([0, text.length, ...list.flatMap((x) => [x.e.offset, x.end])])].sort((a, b) => a - b);
  const stack: typeof list = [];
  let out = '';
  for (let p = 0; p < points.length; p += 1) {
    const pos = points[p] as number;
    // Закрываем всё, что кончается здесь (с переоткрытием перекрывающихся)
    const ending = stack.filter((x) => x.end === pos);
    if (ending.length) {
      const reopen: typeof list = [];
      while (stack.some((x) => x.end === pos)) {
        const top = stack.pop();
        if (!top) break;
        out += top.tag.close;
        if (top.end !== pos) reopen.unshift(top);
      }
      for (const x of reopen) {
        out += x.tag.open;
        stack.push(x);
      }
    }
    for (const x of list.filter((y) => y.e.offset === pos)) {
      out += x.tag.open;
      stack.push(x);
    }
    const next = points[p + 1];
    if (next !== undefined) out += escapeText(text.slice(pos, next));
  }
  while (stack.length) out += (stack.pop() as (typeof list)[number]).tag.close;
  return out;
}

/** Обратное преобразование для превью в панели: премиум-эмодзи → обычный эмодзи-заменитель, без тегов. */
export function htmlToPlain(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}
