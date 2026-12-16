/**
 * Разбор таблицы результатов из CSV, вставки из Google Таблиц/Excel (TSV) и .xlsx.
 * Чистый модуль: строки → записи «подпись команды, игра, место, киллы».
 * Сопоставление подписи с командой — отдельно (team-matching.helpers).
 */

export type ImportRecord = {
  /** Номер строки в файле (с 1) — для понятных сообщений */
  line: number;
  label: string;
  game: number | null;
  place: number | null;
  kills: number | null;
  absent: boolean;
};

export type ImportParse = { records: ImportRecord[]; warnings: string[]; columns: Record<ColumnKey, number | null> };

type ColumnKey = 'team' | 'tag' | 'place' | 'kills' | 'game' | 'absent';

const HEADERS: Record<ColumnKey, RegExp> = {
  team: /^(команда|team|название|name|team name|клан|squad)$/i,
  tag: /^(тег|tag|клантег)$/i,
  place: /^(место|place|placement|pp|позиция|rank|#|топ|top)$/i,
  kills: /^(киллы|килы|kills|kill|kp|фраги|убийства|elims|eliminations|frags)$/i,
  game: /^(игра|game|матч|match|карта|map|№ игры|номер игры)$/i,
  absent: /^(не играла|absent|неявка|dnp|не играли)$/i,
};

const MAX_RECORDS = 400;

/** Разделитель: табуляция (вставка из таблиц), «;» (русский Excel) или «,». */
export function detectDelimiter(text: string): '\t' | ';' | ',' {
  const sample = text.split(/\r?\n/).slice(0, 10).join('\n');
  const count = (ch: string) => sample.split(ch).length - 1;
  const tabs = count('\t');
  const semis = count(';');
  const commas = count(',');
  if (tabs > 0 && tabs >= semis && tabs >= commas) return '\t';
  if (semis > 0 && semis >= commas) return ';';
  return ',';
}

/** CSV/TSV с кавычками ("a;b", "он сказал ""да"""). */
export function parseDelimited(text: string, maxRows = 500): string[][] {
  const clean = text.replace(/^﻿/, '');
  const delim = detectDelimiter(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= maxRows) return rows;
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

function toInt(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const s = raw.trim().replace(/^#/, '').replace(/(st|nd|rd|th|-?е|-?й|место)$/i, '').trim();
  if (!/^\d{1,3}(\.0+)?$/.test(s)) return null;
  return Number.parseInt(s, 10);
}

function isAbsentMark(raw: string | undefined): boolean {
  if (!raw) return false;
  return /^(да|yes|x|х|\+|1|true|dnp|не играла|неявка)$/i.test(raw.trim());
}

/** Колонки по заголовку; без узнаваемого заголовка — «команда, место, киллы» по порядку. */
export function detectColumns(rows: string[][]): { columns: Record<ColumnKey, number | null>; headerRow: boolean } {
  const columns: Record<ColumnKey, number | null> = { team: null, tag: null, place: null, kills: null, game: null, absent: null };
  const header = rows[0] ?? [];
  header.forEach((cell, i) => {
    const h = cell.trim().replace(/\s+/g, ' ');
    for (const key of Object.keys(HEADERS) as ColumnKey[]) if (columns[key] === null && HEADERS[key].test(h)) columns[key] = i;
  });
  const recognized = columns.team !== null && (columns.place !== null || columns.kills !== null);
  if (recognized) return { columns, headerRow: true };
  // Без заголовка: первая колонка с текстом — команда, далее числа — место и киллы
  return { columns: { team: 0, tag: null, place: 1, kills: 2, game: null, absent: null }, headerRow: false };
}

export function buildImportRecords(rows: string[][]): ImportParse {
  const warnings: string[] = [];
  const nonEmpty = rows.map((r, i) => ({ r, line: i + 1 })).filter(({ r }) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) return { records: [], warnings: ['Таблица пустая'], columns: { team: null, tag: null, place: null, kills: null, game: null, absent: null } };
  const { columns, headerRow } = detectColumns(nonEmpty.map((x) => x.r));
  const body = headerRow ? nonEmpty.slice(1) : nonEmpty;
  const records: ImportRecord[] = [];
  for (const { r, line } of body) {
    if (records.length >= MAX_RECORDS) {
      warnings.push(`Взяты первые ${MAX_RECORDS} строк`);
      break;
    }
    const name = (r[columns.team ?? 0] ?? '').trim();
    const tag = columns.tag !== null ? (r[columns.tag] ?? '').trim() : '';
    const label = tag && name ? `[${tag}] ${name}` : name || tag;
    if (!label) continue;
    // Строка «Итого», «Всего» и т.п. — не команда
    if (/^(итого|всего|total|sum)$/i.test(label)) continue;
    const placeRaw = columns.place !== null ? r[columns.place] : undefined;
    const killsRaw = columns.kills !== null ? r[columns.kills] : undefined;
    const place = toInt(placeRaw);
    const kills = toInt(killsRaw);
    const absent = (columns.absent !== null && isAbsentMark(r[columns.absent])) || /^(dnp|-|—|не играла|неявка)$/i.test((placeRaw ?? '').trim());
    if (!absent && place === null && placeRaw && placeRaw.trim() !== '') warnings.push(`Строка ${line}: место «${placeRaw}» не число`);
    if (!absent && kills === null && killsRaw && killsRaw.trim() !== '') warnings.push(`Строка ${line}: киллы «${killsRaw}» не число`);
    records.push({ line, label: label.slice(0, 80), game: columns.game !== null ? toInt(r[columns.game]) : null, place: absent ? null : place, kills: absent ? null : kills, absent });
  }
  if (records.length === 0) warnings.push('Не нашлось ни одной строки с командой');
  return { records, warnings: warnings.slice(0, 20), columns };
}

/** Записи нужной игры: колонка «Игра» есть — только её строки, нет — все. */
export function recordsForGame(records: readonly ImportRecord[], gameNumber: number): { records: ImportRecord[]; otherGames: number[] } {
  const hasGame = records.some((r) => r.game !== null);
  if (!hasGame) return { records: [...records], otherGames: [] };
  const other = new Set<number>();
  const picked: ImportRecord[] = [];
  for (const r of records) {
    if (r.game === gameNumber) picked.push(r);
    else if (r.game !== null) other.add(r.game);
  }
  return { records: picked, otherGames: [...other].sort((a, b) => a - b) };
}

/** CSV-шаблон для судьи: команды группы, пустые места и киллы. «;» — так его открывает русский Excel. */
export function buildTemplateCsv(teams: ReadonlyArray<{ tag: string; name: string }>): string {
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return ['﻿Тег;Команда;Место;Киллы', ...teams.map((t) => `${esc(t.tag)};${esc(t.name)};;`)].join('\r\n');
}

export type MatchedImportRow = { teamId: string; label: string; place: number | null; kills: number | null; absent: boolean; confident: boolean };
export type ImportMatchResult = { rows: MatchedImportRow[]; unmatched: string[]; duplicates: string[] };

/**
 * Сопоставление записей с командами группы. `match` — нечёткий поиск (matchTeamLabel);
 * одна команда дважды — берётся первая строка, остальные в «дублях».
 */
export function matchImportRecords(
  records: readonly ImportRecord[],
  match: (label: string) => { teamId: string; confident: boolean } | null,
): ImportMatchResult {
  const rows: MatchedImportRow[] = [];
  const unmatched: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();
  for (const r of records) {
    const m = match(r.label);
    if (!m) {
      unmatched.push(r.label);
      continue;
    }
    if (seen.has(m.teamId)) {
      duplicates.push(r.label);
      continue;
    }
    seen.add(m.teamId);
    rows.push({ teamId: m.teamId, label: r.label, place: r.place, kills: r.kills, absent: r.absent, confident: m.confident });
  }
  return { rows, unmatched, duplicates };
}
