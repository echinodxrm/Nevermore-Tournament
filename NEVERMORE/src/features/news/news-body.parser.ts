/**
 * Разметка текста новостей — намеренно маленькая и безопасная (никакого HTML):
 *   ## Подзаголовок
 *   - пункт списка
 *   **жирный**, [текст](https://ссылка), голые https://ссылки
 *   пустая строка — новый абзац
 * Результат — дерево токенов; сайт рисует его React-элементами (без dangerouslySetInnerHTML).
 * Ссылки — только https и только http(s)-схема: javascript:, data: и прочее становятся текстом.
 */

export type Inline = { type: 'text'; text: string } | { type: 'bold'; text: string } | { type: 'link'; text: string; href: string };
export type Block = { type: 'p'; inline: Inline[] } | { type: 'h'; inline: Inline[] } | { type: 'ul'; items: Inline[][] };

const MAX_BLOCKS = 400;

export function safeHref(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const INLINE = /\*\*([^*\n]{1,300})\*\*|\[([^\]\n]{1,200})\]\((https:\/\/[^\s)]{1,500})\)|(https:\/\/[^\s<>()]{1,500})/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  const push = (t: string) => {
    if (!t) return;
    const prev = out[out.length - 1];
    if (prev?.type === 'text') prev.text += t;
    else out.push({ type: 'text', text: t });
  };
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    push(text.slice(last, at));
    if (m[1] !== undefined) out.push({ type: 'bold', text: m[1] });
    else if (m[2] !== undefined && m[3] !== undefined) {
      const href = safeHref(m[3]);
      if (href) out.push({ type: 'link', text: m[2], href });
      else push(m[0]);
    } else if (m[4] !== undefined) {
      // Точка или запятая в конце — знак препинания, а не часть ссылки
      const trimmed = m[4].replace(/[.,;:!?]+$/, '');
      const href = safeHref(trimmed);
      if (href) {
        out.push({ type: 'link', text: trimmed.replace(/^https:\/\//, ''), href });
        push(m[4].slice(trimmed.length));
      } else push(m[4]);
    }
    last = at + m[0].length;
  }
  push(text.slice(last));
  return out;
}

export function parseNewsBody(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];
  let list: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', inline: parseInline(para.join(' ').replace(/\s+/g, ' ').trim()) });
    para = [];
  };
  const flushList = () => {
    if (list.length) blocks.push({ type: 'ul', items: list.map((l) => parseInline(l)) });
    list = [];
  };
  for (const raw of lines) {
    if (blocks.length >= MAX_BLOCKS) break;
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    const heading = /^#{2,3}\s+(.+)$/.exec(line);
    if (heading?.[1]) {
      flushPara();
      flushList();
      blocks.push({ type: 'h', inline: parseInline(heading[1]) });
      continue;
    }
    const item = /^[-•*]\s+(.+)$/.exec(line);
    if (item?.[1]) {
      flushPara();
      list.push(item[1]);
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return blocks;
}

/** Время чтения для подписи «3 мин чтения» (≈180 слов в минуту). */
export function readingMinutes(source: string): number {
  const words = source.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 180));
}
