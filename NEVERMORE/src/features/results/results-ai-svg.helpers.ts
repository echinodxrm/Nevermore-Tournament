/**
 * Картинка итогов через Claude Haiku 5.5 (effort low): промпт с точными данными, проверка и
 * очистка SVG, который вернула модель. Чистый модуль без алиасов — покрыт unit-тестами.
 * Модель только рисует: цифры и названия приходят из базы, и SVG принимается, только если
 * все команды и очки в нём есть ровно такими, как в данных.
 */
export const AI_SVG_WIDTH = 1080;
export const AI_SVG_HEIGHT = 1350;
export const AI_MAX_ROWS = 20;

export type AiResultsData = {
  tournament: string;
  stage: string;
  group: string;
  gameNumber: number;
  gamesPublished: number;
  gamesTotal: number;
  updated: boolean;
  winner: { name: string; tag: string; points: number; kills: number } | null;
  records: string[];
  rows: Array<{ rank: number; name: string; tag: string; wwcd: number; kills: number; total: number }>;
};

export const AI_SYSTEM_PROMPT = [
  'You are a sports graphics designer who writes raw SVG by hand. You produce one standings poster for a PUBG Mobile esports tournament.',
  'Output rules (strict):',
  `- Reply with a single <svg> element and nothing else: no markdown fences, no comments, no explanations.`,
  `- Root: <svg xmlns="http://www.w3.org/2000/svg" width="${AI_SVG_WIDTH}" height="${AI_SVG_HEIGHT}" viewBox="0 0 ${AI_SVG_WIDTH} ${AI_SVG_HEIGHT}">.`,
  '- Allowed elements: svg, g, defs, linearGradient, radialGradient, stop, rect, circle, ellipse, line, polyline, polygon, path, text, tspan, clipPath, title.',
  '- Forbidden: <image>, <script>, <style>, <foreignObject>, <use>, <a>, any href or xlink:href, any url() except url(#id) for gradients and clip paths, event attributes, external fonts.',
  '- Text: font-family="Inter, sans-serif". Use font-weight 400/600/700/900 only. Escape & < > in text as &amp; &lt; &gt;.',
  '- Copy every team name, tag and number exactly as given in the data, character for character. Never invent, round, translate or reorder rows.',
  'Design brief:',
  '- Brand NEVERMORE: background #09070A with a subtle diagonal red glow (#E50F18 at low opacity); cards #131014, raised #1C171C, lines #2B2228; accent red #E50F18 / #FF5C64; gold #F4C451 for the leader.',
  '- Header (top ~260px): tournament name large and bold, then "stage · group" and "Game N of M" (use the language of the data: Russian labels «Игра N из M», «Итоги»). If updated is true, add a small badge «обновлено».',
  '- If winner is present, a WWCD strip under the header: «WWCD — [TAG] Name · points pts · kills kills».',
  '- Table below: columns #, Команда (tag then name), WWCD, Киллы, Очки (points right-aligned and bold). Rows alternate #131014 / #1C171C, row height so that all rows fit above the footer. Ranks 1–3 get gold / silver (#C9CED6) / bronze (#C98A5A) rank badges.',
  '- Long names: shrink font-size for that row rather than overflowing; never cut a name.',
  '- Footer (bottom ~70px): records lines if given (small, muted #9A8F97), and «nevermore» wordmark at the right in accent red.',
].join('\n');

export function buildAiUserPrompt(data: AiResultsData): string {
  const rows = data.rows.slice(0, AI_MAX_ROWS);
  return [
    'Draw the standings poster for this data. Rows are already sorted; keep this order.',
    '<data>',
    JSON.stringify({ ...data, rows }, null, 1),
    '</data>',
  ].join('\n');
}

/** Ответ модели → только сам <svg>…</svg> (на случай ```-обёртки или текста вокруг). */
export function extractSvg(text: string): string | null {
  const start = text.indexOf('<svg');
  const end = text.lastIndexOf('</svg>');
  if (start < 0 || end < start) return null;
  return text.slice(start, end + '</svg>'.length);
}

const ALLOWED = new Set(['svg', 'g', 'defs', 'lineargradient', 'radialgradient', 'stop', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'clippath', 'title']);

/** Безопасность: только разрешённые теги, без ссылок наружу, скриптов и обработчиков. */
export function sanitizeSvg(svg: string): { ok: true; svg: string } | { ok: false; reason: string } {
  if (svg.length > 400_000) return { ok: false, reason: 'too_large' };
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(svg)) return { ok: false, reason: 'doctype' };
  for (const m of svg.matchAll(/<\/?\s*([A-Za-z][\w:-]*)/g)) {
    if (!ALLOWED.has((m[1] as string).toLowerCase())) return { ok: false, reason: `tag:${m[1]}` };
  }
  if (/\son[a-z]+\s*=/i.test(svg)) return { ok: false, reason: 'event' };
  if (/(?:xlink:)?href\s*=/i.test(svg)) return { ok: false, reason: 'href' };
  if (/javascript:|data:|@import/i.test(svg)) return { ok: false, reason: 'scheme' };
  for (const m of svg.matchAll(/url\(\s*([^)]*)\)/gi)) {
    if (!/^['"]?#[\w-]+['"]?$/.test((m[1] as string).trim())) return { ok: false, reason: 'url' };
  }
  const head = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '';
  if (!new RegExp(`viewBox\\s*=\\s*["']0 0 ${AI_SVG_WIDTH} ${AI_SVG_HEIGHT}["']`).test(head)) return { ok: false, reason: 'viewbox' };
  return { ok: true, svg };
}

function xmlEscape(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Текст всех <text>/<tspan> одной строкой (для сверки с данными). */
export function svgText(svg: string): string {
  return [...svg.matchAll(/>([^<>]+)</g)].map((m) => (m[1] as string).trim()).filter(Boolean).join(' ');
}

/** Все команды с очками на месте и турнир в шапке — иначе картинку не отправляем. */
export function verifySvg(svg: string, data: AiResultsData): { ok: true } | { ok: false; missing: string[] } {
  const text = svgText(svg).replace(/\s+/g, ' ');
  const has = (v: string) => text.includes(xmlEscape(v).replace(/\s+/g, ' '));
  const missing: string[] = [];
  if (!has(data.tournament)) missing.push(data.tournament);
  for (const r of data.rows.slice(0, AI_MAX_ROWS)) {
    if (!has(r.name)) missing.push(r.name);
    // Очки — отдельным словом/числом где-то в тексте
    if (!new RegExp(`(^|[^\\d.,])${String(r.total).replace('.', '[.,]')}([^\\d]|$)`).test(text)) missing.push(`${r.name}:${r.total}`);
  }
  return missing.length ? { ok: false, missing } : { ok: true };
}
