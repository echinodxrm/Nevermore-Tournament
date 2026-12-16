/**
 * Быстрая картинка итогов: таблицу рисует код по готовому шаблону, а Claude Haiku (effort low)
 * за пару секунд выбирает только оформление — вариант шапки, акцентный цвет, заголовок.
 * Цифры и названия всегда из базы (модель их не трогает), поэтому ошибок в таблице не бывает,
 * а без ИИ (нет ключа, таймаут) картинка всё равно готова — со стилем по умолчанию.
 * Чистый модуль без алиасов — покрыт unit-тестами.
 */
import { AI_MAX_ROWS, AI_SVG_HEIGHT, AI_SVG_WIDTH, type AiResultsData } from './results-ai-svg.helpers.ts';

export type PosterStyle = {
  variant: 'classic' | 'bold';
  accent: string;
  glow: string;
  headline: string;
  subline: string;
};

export const DEFAULT_STYLE: PosterStyle = { variant: 'classic', accent: '#E50F18', glow: '#5E0A10', headline: 'ИТОГИ', subline: '' };

/** Системный промпт: короткий JSON, без SVG — поэтому ответ приходит за секунды. */
export const STYLE_SYSTEM_PROMPT = [
  'You art-direct a PUBG Mobile esports standings poster. The table itself is rendered by code from exact data; you only choose the styling.',
  'Reply with ONE JSON object and nothing else:',
  '{"variant":"classic"|"bold","accent":"#RRGGBB","glow":"#RRGGBB","headline":string,"subline":string}',
  'Rules:',
  '- accent: a saturated color that keeps white text readable (contrast ≥ 4.5:1 with #FFFFFF). Prefer the suggested theme accent unless the data mood clearly calls for gold (final, record) or another hue.',
  '- glow: a darker shade of accent for background glow.',
  '- headline: Russian, UPPERCASE, max 22 characters, e.g. «ИТОГИ ИГРЫ 3», «ФИНАЛ · ИГРА 5», «ГРУППА A1 — ИТОГИ».',
  '- subline: Russian, max 40 characters, factual (stage, group, progress). No team names, no numbers that are not in the data, no emojis.',
  '- variant: "bold" for finals or a WWCD with many kills, otherwise "classic".',
].join('\n');

export function buildStyleUserPrompt(data: AiResultsData, themeAccent: string): string {
  return JSON.stringify({
    themeAccent,
    tournament: data.tournament,
    stage: data.stage,
    group: data.group,
    game: `${data.gameNumber}/${data.gamesTotal}`,
    rows: data.rows.length,
    winnerKills: data.winner?.kills ?? null,
    updated: data.updated,
  });
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

/** Ответ модели → стиль. Всё непонятное заменяется значениями по умолчанию; светлый акцент отбрасывается. */
export function parseStyle(raw: unknown, fallbackAccent = DEFAULT_STYLE.accent): PosterStyle {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const accentOk = typeof o.accent === 'string' && HEX.test(o.accent) && 1.05 / (luminance(o.accent) + 0.05) >= 4.5;
  const accent = accentOk ? (o.accent as string) : fallbackAccent;
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max) : '');
  return {
    variant: o.variant === 'bold' ? 'bold' : 'classic',
    accent,
    glow: typeof o.glow === 'string' && HEX.test(o.glow) ? o.glow : DEFAULT_STYLE.glow,
    headline: clean(o.headline, 22) || DEFAULT_STYLE.headline,
    subline: clean(o.subline, 40),
  };
}

export function xml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

/** Ширина текста «на глаз» для подбора размера шрифта (Inter ~0.56 em на символ). */
function fit(text: string, maxWidth: number, size: number, min = 18, em = 0.56): number {
  const est = text.length * size * em;
  return est <= maxWidth ? size : Math.max(min, Math.floor((maxWidth / (text.length * em)) * 10) / 10);
}

const RANK = ['#F4C451', '#C9CED6', '#C98A5A'];

/** SVG 1080×1350 из точных данных и стиля. Все тексты экранированы, ссылок и картинок нет. */
export function buildResultsSvg(data: AiResultsData, style: PosterStyle): string {
  const W = AI_SVG_WIDTH;
  const H = AI_SVG_HEIGHT;
  const rows = data.rows.slice(0, AI_MAX_ROWS);
  // Одна колонка всегда: в две колонки длинные названия не помещаются целиком
  const split = false;
  const headerH = style.variant === 'bold' ? 330 : 280;
  const winnerH = data.winner ? 86 : 0;
  const footerH = 80;
  const top = headerH + winnerH + 64;
  const perCol = split ? Math.ceil(rows.length / 2) : rows.length;
  const rowH = Math.min(62, Math.floor((H - top - footerH) / Math.max(perCol, 1)));
  const colW = split ? (W - 120) / 2 : W - 96;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(
    `<defs><radialGradient id="glow" cx="0.85" cy="0.05" r="0.9"><stop offset="0" stop-color="${style.glow}" stop-opacity="0.9"/><stop offset="1" stop-color="#09070A" stop-opacity="0"/></radialGradient>` +
      `<linearGradient id="bar" x1="0" x2="1"><stop offset="0" stop-color="${style.accent}"/><stop offset="1" stop-color="${style.accent}" stop-opacity="0.2"/></linearGradient></defs>`,
  );
  out.push(`<rect width="${W}" height="${H}" fill="#09070A"/><rect width="${W}" height="${H}" fill="url(#glow)"/>`);
  // Диагональные полосы — фирменная «зона»
  for (let i = 0; i < 6; i += 1) out.push(`<path d="M${W - 420 + i * 70} 0 L${W - 220 + i * 70} 0 L${W - 620 + i * 70} ${headerH} L${W - 820 + i * 70} ${headerH} Z" fill="${style.accent}" fill-opacity="${0.04 + i * 0.01}"/>`);

  // Шапка
  // Название — жирное и часто КАПСОМ: широкие буквы, считаем с запасом
  const titleSize = fit(data.tournament, W - 140, style.variant === 'bold' ? 76 : 64, 30, 0.72);
  out.push(`<rect x="48" y="56" width="10" height="${style.variant === 'bold' ? 150 : 120}" rx="5" fill="${style.accent}"/>`);
  out.push(`<text x="80" y="104" font-family="Inter, sans-serif" font-size="30" font-weight="900" fill="${style.accent}" letter-spacing="2">${xml(style.headline)}</text>`);
  out.push(`<text x="80" y="${104 + titleSize + 8}" font-family="Inter, sans-serif" font-size="${titleSize}" font-weight="900" fill="#FFFFFF">${xml(data.tournament)}</text>`);
  const sub = style.subline || `${data.stage} · ${data.group}`;
  out.push(`<text x="80" y="${headerH - 46}" font-family="Inter, sans-serif" font-size="28" font-weight="600" fill="#A89EA4">${xml(sub)} · Игра ${data.gameNumber} из ${data.gamesTotal}${data.updated ? ' · обновлено' : ''}</text>`);

  // WWCD
  if (data.winner) {
    const y = headerH;
    out.push(`<rect x="48" y="${y}" width="${W - 96}" height="64" rx="16" fill="#F4C451" fill-opacity="0.12" stroke="#F4C451" stroke-opacity="0.5"/>`);
    const line = `WWCD — [${data.winner.tag}] ${data.winner.name} · ${fmt(data.winner.points)} pts · ${data.winner.kills} kills`;
    out.push(`<text x="72" y="${y + 42}" font-family="Inter, sans-serif" font-size="${fit(line, W - 150, 28, 18)}" font-weight="700" fill="#F4C451">${xml(line)}</text>`);
  }

  // Таблица: одна или две колонки
  const drawHead = (x: number, w: number) => {
    const y = top - 18;
    out.push(`<text x="${x + 16}" y="${y}" font-family="Inter, sans-serif" font-size="20" font-weight="600" fill="#A89EA4">#</text>`);
    out.push(`<text x="${x + 76}" y="${y}" font-family="Inter, sans-serif" font-size="20" font-weight="600" fill="#A89EA4">Команда</text>`);
    out.push(`<text x="${x + w - 210}" y="${y}" font-family="Inter, sans-serif" font-size="20" font-weight="600" fill="#A89EA4" text-anchor="end">WWCD</text>`);
    out.push(`<text x="${x + w - 120}" y="${y}" font-family="Inter, sans-serif" font-size="20" font-weight="600" fill="#A89EA4" text-anchor="end">Килы</text>`);
    out.push(`<text x="${x + w - 20}" y="${y}" font-family="Inter, sans-serif" font-size="20" font-weight="600" fill="#A89EA4" text-anchor="end">Очки</text>`);
  };
  const cols = split ? [0, 1] : [0];
  for (const c of cols) drawHead(48 + c * (colW + 24), colW);
  rows.forEach((r, i) => {
    const c = split && i >= perCol ? 1 : 0;
    const x = 48 + c * (colW + 24);
    const y = top + (i - c * perCol) * rowH;
    out.push(`<rect x="${x}" y="${y}" width="${colW}" height="${rowH - 6}" rx="12" fill="${i % 2 ? '#1C171C' : '#131014'}"/>`);
    if (r.rank <= 3) out.push(`<rect x="${x}" y="${y}" width="6" height="${rowH - 6}" rx="3" fill="${RANK[r.rank - 1]}"/>`);
    const mid = y + (rowH - 6) / 2 + 9;
    const fs = Math.min(28, rowH * 0.45);
    out.push(`<text x="${x + 24}" y="${mid}" font-family="Inter, sans-serif" font-size="${fs}" font-weight="900" fill="${r.rank <= 3 ? RANK[r.rank - 1] : '#FFFFFF'}">${r.rank}</text>`);
    const label = `[${r.tag}] ${r.name}`;
    const nameMax = colW - 76 - 240;
    out.push(`<text x="${x + 76}" y="${mid}" font-family="Inter, sans-serif" font-size="${fit(label, nameMax, fs, 14)}" font-weight="700" fill="#FFFFFF"><tspan fill="#A89EA4">[${xml(r.tag)}]</tspan> ${xml(r.name)}</text>`);
    out.push(`<text x="${x + colW - 210}" y="${mid}" font-family="Inter, sans-serif" font-size="${fs}" font-weight="600" fill="#FFFFFF" text-anchor="end">${r.wwcd}</text>`);
    out.push(`<text x="${x + colW - 120}" y="${mid}" font-family="Inter, sans-serif" font-size="${fs}" font-weight="600" fill="#FFFFFF" text-anchor="end">${r.kills}</text>`);
    out.push(`<text x="${x + colW - 20}" y="${mid}" font-family="Inter, sans-serif" font-size="${fs}" font-weight="900" fill="${r.rank === 1 ? '#F4C451' : '#FFFFFF'}" text-anchor="end">${fmt(r.total)}</text>`);
  });

  // Подвал
  const fy = H - 34;
  data.records.slice(0, 2).forEach((rec, i) => {
    out.push(`<text x="48" y="${fy - 30 + i * 28}" font-family="Inter, sans-serif" font-size="20" font-weight="400" fill="#9A8F97">${xml(rec.slice(0, 90))}</text>`);
  });
  out.push(`<rect x="${W - 260}" y="${fy - 30}" width="212" height="4" rx="2" fill="url(#bar)"/>`);
  out.push(`<text x="${W - 48}" y="${fy}" font-family="Inter, sans-serif" font-size="30" font-weight="900" fill="${style.accent}" text-anchor="end" letter-spacing="1">nevermore</text>`);
  out.push('</svg>');
  return out.join('');
}
