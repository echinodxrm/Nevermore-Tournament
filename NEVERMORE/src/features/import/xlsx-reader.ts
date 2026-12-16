import { inflateRawSync } from 'node:zlib';

/**
 * Минимальное чтение .xlsx без сторонних библиотек: zip (central directory) → первый лист
 * → значения ячеек строками. Формулы не вычисляются (берётся сохранённое значение),
 * стили и даты не разбираются — для таблицы «команда / место / киллы» этого достаточно.
 * Защита от zip-бомб: лимиты на число файлов и распакованный размер.
 */

export class XlsxError extends Error {}

const MAX_ENTRIES = 2000;
const MAX_UNPACKED = 20 * 1024 * 1024;

type Entry = { name: string; method: number; compressedSize: number; size: number; offset: number };

function readEntries(buf: Buffer): Map<string, Entry> {
  // End of central directory: ищем сигнатуру с конца (комментарий до 64 КБ)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxError('Файл не похож на .xlsx');
  const count = buf.readUInt16LE(eocd + 10);
  if (count > MAX_ENTRIES) throw new XlsxError('Слишком сложный файл');
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Entry>();
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new XlsxError('Повреждённый .xlsx');
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    out.set(name, { name, method, compressedSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function readFile(buf: Buffer, entry: Entry, budget: { left: number }): string {
  const p = entry.offset;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== 0x04034b50) throw new XlsxError('Повреждённый .xlsx');
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.size > budget.left) throw new XlsxError('Файл слишком большой после распаковки');
  let raw: Buffer;
  if (entry.method === 0) raw = data;
  else if (entry.method === 8) raw = inflateRawSync(data, { maxOutputLength: budget.left });
  else throw new XlsxError('Неподдерживаемое сжатие в .xlsx');
  budget.left -= raw.length;
  return raw.toString('utf8');
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

/** Текст элемента: все <t>…</t> внутри (rich text состоит из нескольких кусков). */
function innerText(xml: string): string {
  let out = '';
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += decodeXml(m[1] as string);
  return out;
}

/** «AB12» → номер колонки с нуля (27). */
export function columnIndex(ref: string): number {
  const letters = (ref.match(/^[A-Z]+/) ?? [''])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Первый лист книги как массив строк. */
export function readXlsxFirstSheet(bytes: Uint8Array, maxRows = 500): string[][] {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = readEntries(buf);
  const budget = { left: MAX_UNPACKED };

  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = entries.get('xl/workbook.xml');
  const rels = entries.get('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const firstSheet = readFile(buf, wb, budget).match(/<sheet\b[^>]*\br:id="([^"]+)"/);
    if (firstSheet) {
      const relXml = readFile(buf, rels, budget);
      for (const m of relXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
        const attrs = m[1] as string;
        if (attrs.includes(`Id="${firstSheet[1]}"`)) {
          const target = attrs.match(/Target="([^"]+)"/)?.[1];
          if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
        }
      }
    }
  }
  const sheet = entries.get(sheetPath);
  if (!sheet) throw new XlsxError('В книге нет листов');

  const shared: string[] = [];
  const sst = entries.get('xl/sharedStrings.xml');
  if (sst) for (const m of readFile(buf, sst, budget).matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(innerText(m[1] as string));

  const xml = readFile(buf, sheet, budget);
  const rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= maxRows) break;
    const row: string[] = [];
    let auto = 0;
    for (const cm of (rm[1] as string).matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1] as string;
      const body = cm[2] ?? '';
      const ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1];
      const col = ref ? columnIndex(ref) : auto;
      auto = col + 1;
      const type = attrs.match(/\bt="([^"]+)"/)?.[1];
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      if (type === 's' && v !== undefined) value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = innerText(body);
      else if (v !== undefined) value = decodeXml(v);
      if (col > 50) continue;
      while (row.length < col) row.push('');
      row[col] = value.trim();
    }
    rows.push(row);
  }
  return rows;
}
