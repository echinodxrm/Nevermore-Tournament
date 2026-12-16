/**
 * SEC-11. Проверка загружаемого шрифта без сторонних библиотек: разбираем заголовок sfnt
 * (TTF/OTF), таблицы cmap, name, OS/2, fvar. Принимаем только статичные TTF/OTF с кириллицей
 * и латиницей. WOFF/WOFF2/коллекции и вариативные шрифты отклоняются: отрисовщик берёт
 * у вариативного шрифта только начертание по умолчанию (жирность «пропадает»).
 */
export const FONT_MAX_BYTES = 5 * 1024 * 1024;
export const FONT_REQUIRED_CHARS = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюяABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export type FontInfo = { format: 'ttf' | 'otf'; family: string; weight: number; italic: boolean };
export type FontCheck = { ok: true; info: FontInfo } | { ok: false; error: string };

type Table = { offset: number; length: number };

function readTables(b: Uint8Array): Map<string, Table> | null {
  if (b.length < 12) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const numTables = v.getUint16(4);
  if (numTables === 0 || numTables > 100 || 12 + numTables * 16 > b.length) return null;
  const tables = new Map<string, Table>();
  for (let i = 0; i < numTables; i += 1) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(b[at] as number, b[at + 1] as number, b[at + 2] as number, b[at + 3] as number);
    const offset = v.getUint32(at + 8);
    const length = v.getUint32(at + 12);
    if (offset + length > b.length) return null;
    tables.set(tag, { offset, length });
  }
  return tables;
}

/** Множество кодовых точек из лучшей подтаблицы cmap (формат 12 или 4, Unicode). */
function cmapCovers(b: Uint8Array, cmap: Table, chars: readonly number[]): boolean | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const base = cmap.offset;
  if (cmap.length < 4) return null;
  const n = v.getUint16(base + 2);
  let best: { offset: number; format: number } | null = null;
  for (let i = 0; i < n; i += 1) {
    const rec = base + 4 + i * 8;
    if (rec + 8 > base + cmap.length) return null;
    const platform = v.getUint16(rec);
    const encoding = v.getUint16(rec + 2);
    const offset = base + v.getUint32(rec + 4);
    if (offset + 2 > b.length) return null;
    const format = v.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode || (format !== 4 && format !== 12)) continue;
    if (!best || (format === 12 && best.format === 4)) best = { offset, format };
  }
  if (!best) return null;
  const has = (cp: number): boolean => {
    const o = (best as { offset: number }).offset;
    if ((best as { format: number }).format === 12) {
      const groups = v.getUint32(o + 12);
      for (let g = 0; g < groups; g += 1) {
        const at = o + 16 + g * 12;
        if (at + 12 > b.length) return false;
        if (cp >= v.getUint32(at) && cp <= v.getUint32(at + 4)) return true;
      }
      return false;
    }
    const segX2 = v.getUint16(o + 6);
    const ends = o + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const rangeOffsets = deltas + segX2;
    if (rangeOffsets + segX2 > b.length) return false;
    for (let s = 0; s < segX2 / 2; s += 1) {
      const end = v.getUint16(ends + s * 2);
      if (cp > end) continue;
      const start = v.getUint16(starts + s * 2);
      if (cp < start) return false;
      const ro = v.getUint16(rangeOffsets + s * 2);
      if (ro === 0) return ((cp + v.getUint16(deltas + s * 2)) & 0xffff) !== 0;
      const glyphAt = rangeOffsets + s * 2 + ro + (cp - start) * 2;
      return glyphAt + 2 <= b.length && v.getUint16(glyphAt) !== 0;
    }
    return false;
  };
  return chars.every(has);
}

function readFamily(b: Uint8Array, name: Table): string | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const base = name.offset;
  const count = v.getUint16(base + 2);
  const strings = base + v.getUint16(base + 4);
  let pick: { id: number; text: string } | null = null;
  for (let i = 0; i < count; i += 1) {
    const rec = base + 6 + i * 12;
    if (rec + 12 > base + name.length) break;
    const platform = v.getUint16(rec);
    const nameId = v.getUint16(rec + 6);
    const len = v.getUint16(rec + 8);
    const off = strings + v.getUint16(rec + 10);
    if (platform !== 3 || (nameId !== 1 && nameId !== 16) || off + len > b.length) continue;
    let text = '';
    for (let j = 0; j + 1 < len; j += 2) text += String.fromCharCode(v.getUint16(off + j));
    // Типографское имя (16) точнее, чем «семейство для старых программ» (1)
    if (!pick || nameId === 16) pick = { id: nameId, text };
  }
  return pick?.text.trim() || null;
}

export function checkFontBytes(bytes: Uint8Array): FontCheck {
  if (bytes.length === 0) return { ok: false, error: 'Пустой файл' };
  if (bytes.length > FONT_MAX_BYTES) return { ok: false, error: 'Шрифт больше 5 МБ' };
  const sig = String.fromCharCode(...bytes.slice(0, 4));
  if (sig === 'wOFF' || sig === 'wOF2') return { ok: false, error: 'WOFF не поддерживается — загрузите TTF или OTF' };
  if (sig === 'ttcf') return { ok: false, error: 'Коллекции шрифтов (.ttc) не поддерживаются — загрузите один TTF или OTF' };
  const isTtf = bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0;
  const isOtf = sig === 'OTTO';
  if (!isTtf && !isOtf && sig !== 'true') return { ok: false, error: 'Это не файл шрифта TTF/OTF' };
  const tables = readTables(bytes);
  if (!tables) return { ok: false, error: 'Файл шрифта повреждён' };
  if (tables.has('fvar')) return { ok: false, error: 'Вариативный шрифт: загрузите отдельный файл нужного начертания (например, Bold или Black)' };
  const cmap = tables.get('cmap');
  const name = tables.get('name');
  if (!cmap || !name) return { ok: false, error: 'В шрифте нет таблицы символов' };
  const covers = cmapCovers(bytes, cmap, [...FONT_REQUIRED_CHARS].map((c) => c.codePointAt(0) as number));
  if (covers === null) return { ok: false, error: 'Не удалось прочитать таблицу символов шрифта' };
  if (!covers) return { ok: false, error: 'В шрифте нет кириллицы (или латиницы и цифр) — названия команд превратятся в квадраты' };
  const family = readFamily(bytes, name);
  if (!family) return { ok: false, error: 'В шрифте нет названия семейства' };
  let weight = 400;
  let italic = false;
  const os2 = tables.get('OS/2');
  if (os2 && os2.length >= 64) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    weight = Math.min(900, Math.max(100, v.getUint16(os2.offset + 4)));
    italic = (v.getUint16(os2.offset + 62) & 1) === 1;
  }
  return { ok: true, info: { format: isOtf ? 'otf' : 'ttf', family: family.slice(0, 80), weight, italic } };
}
