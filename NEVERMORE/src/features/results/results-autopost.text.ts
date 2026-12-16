/**
 * Текст автопоста итогов в Telegram (parse_mode HTML). Чистый модуль: без импортов проекта,
 * чтобы тесты шли на node без сборки. Все строки из БД экранируются.
 */

export type AutopostRow = { rank: number; name: string; tag: string; total: number; kills: number; wwcd: number };

export type AutopostInput = {
  tournamentTitle: string;
  stageName: string;
  groupName: string;
  /** Номер только что опубликованной игры */
  gameNumber: number;
  gamesPublished: number;
  gamesTotal: number;
  /** WWCD: команда с 1 местом в этой игре, её очки и киллы за игру */
  winner: { name: string; tag: string; points: number; kills: number } | null;
  /** «Новый рекорд стадии …» — уже готовые строки */
  newRecords: string[];
  /** Текущие рекорды стадий турнира — готовые строки */
  stageRecords: string[];
  /** Повторная публикация после исправления */
  updated: boolean;
  rows: AutopostRow[];
  /** Ссылка на таблицу турнира на сайте (https) */
  url: string | null;
};

export const TEXT_LIMIT = 4096;
export const CAPTION_LIMIT = 1024;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const MEDALS = ['🥇', '🥈', '🥉'];

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function header(input: AutopostInput): string[] {
  const progress = input.gamesTotal > 0 ? `${input.gamesPublished} из ${input.gamesTotal}` : String(input.gamesPublished);
  const lines: string[] = [];
  if (input.winner) {
    lines.push(`🍗 <b>WWCD — [${escapeHtml(input.winner.tag)}] ${escapeHtml(input.winner.name)}</b>`);
    lines.push(`Игра ${input.gameNumber}: ${fmt(input.winner.points)} pts, ${input.winner.kills} килл.`);
  }
  lines.push(`<b>${escapeHtml(input.tournamentTitle)}</b>`);
  lines.push(`${escapeHtml(input.stageName)} · ${escapeHtml(input.groupName)} — итоги игры ${input.gameNumber} (сыграно ${progress})${input.updated ? ' · обновлено' : ''}`);
  for (const r of input.newRecords) lines.push(`🔥 ${escapeHtml(r)}`);
  return lines;
}

function rowLine(r: AutopostRow): string {
  const mark = MEDALS[r.rank - 1] ?? `${r.rank}.`;
  const wwcd = r.wwcd > 0 ? ` · 🍗${r.wwcd}` : '';
  return `${mark} ${escapeHtml(r.name)} — <b>${fmt(r.total)}</b> (${r.kills} килл.${wwcd})`;
}

/**
 * Сообщение: WWCD, рекорды, таблица, рекорды стадий, ссылка. Строк таблицы столько,
 * сколько влезает в лимит Telegram (не больше maxRows); не влезает — убираются рекорды стадий.
 */
export function buildAutopostText(input: AutopostInput, opts: { maxRows: number; limit: number }): string {
  const head = header(input);
  const final = input.gamesTotal > 0 && input.gamesPublished >= input.gamesTotal;
  const rows = [...input.rows].sort((a, b) => a.rank - b.rank).slice(0, Math.max(0, opts.maxRows));
  const assemble = (n: number, withRecords: boolean): string => {
    const body = rows.slice(0, n).map(rowLine);
    const more = input.rows.length > n ? [`…и ещё ${input.rows.length - n}`] : [];
    const tail: string[] = [];
    if (final) tail.push('Все игры стадии сыграны — таблица итоговая.');
    if (withRecords && input.stageRecords.length) tail.push('🏆 Рекорды стадий:', ...input.stageRecords.map(escapeHtml));
    if (input.url) tail.push(`Полная таблица: ${escapeHtml(input.url)}`);
    return [...head, '', ...body, ...more, ...(tail.length ? ['', ...tail] : [])].join('\n');
  };
  for (const withRecords of [true, false]) {
    let n = rows.length;
    let text = assemble(n, withRecords);
    while (text.length > opts.limit && n > 0) {
      n -= 1;
      text = assemble(n, withRecords);
    }
    if (text.length <= opts.limit) return text;
  }
  const text = assemble(0, false);
  return text.length > opts.limit ? text.slice(0, opts.limit - 1) + '…' : text;
}

/** Победитель игры по строкам таблицы: место 1 в perGame[gameNumber]. */
export function findGameWinner(
  rows: ReadonlyArray<{ teamId: string; perGame: Record<number, { place: number | null; absent: boolean } | undefined> }>,
  gameNumber: number,
): string | null {
  for (const r of rows) {
    const cell = r.perGame[gameNumber];
    if (cell && !cell.absent && cell.place === 1) return r.teamId;
  }
  return null;
}
