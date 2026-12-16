import { cleanLine, deriveTag, parseTeamHeader } from '../proof/proof-submission.parser.ts';

/**
 * Быстрые команды в теме тимлиста (без «/»), только для админов чата:
 *   «-4»                         — убрать команду из слота 4
 *   «4 Название | ТЕГ | @кеп»    — вписать команду в слот 4
 *   «+v 4» / «-v 4»              — поставить / снять VIP
 */
export type SlotCommand =
  | { kind: 'release'; slot: number }
  | { kind: 'vip'; slot: number; on: boolean }
  | { kind: 'put'; slot: number; name: string; tag: string; captain: string | null };

const MAX_SLOT = 200;

function slotNumber(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= MAX_SLOT ? n : null;
}

export function parseSlotCommand(text: string | undefined): SlotCommand | null {
  if (!text || text.length > 200 || text.includes('\n')) return null;
  const t = cleanLine(text);
  let m = /^-\s*(\d{1,3})$/.exec(t);
  if (m) {
    const slot = slotNumber(m[1] as string);
    return slot ? { kind: 'release', slot } : null;
  }
  m = /^([+-])\s*[vв]\s*(\d{1,3})$/i.exec(t);
  if (m) {
    const slot = slotNumber(m[2] as string);
    return slot ? { kind: 'vip', slot, on: m[1] === '+' } : null;
  }
  m = /^(\d{1,3})[.)]?\s+(.+)$/.exec(t);
  if (m && (m[2] as string).includes('|')) {
    const slot = slotNumber(m[1] as string);
    const header = parseTeamHeader(m[2] as string);
    if (!slot || !header) return null;
    return { kind: 'put', slot, name: header.name, tag: header.tag ?? deriveTag(header.name), captain: header.captain };
  }
  return null;
}
