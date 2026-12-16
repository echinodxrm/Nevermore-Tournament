import { createHash } from 'node:crypto';

/**
 * Розыгрыш 31 декабря (commit–reveal). До старта владелец фиксирует случайный seed, публично
 * виден только SHA-256 от него. После розыгрыша seed раскрывается, и любой может пересчитать
 * победителей этим же кодом. Telegram ID наружу не выходят: у каждого участника публичный код
 * sha256("nm-advent:" + seed + ":" + id), свой код человек видит в адвенте.
 */
export type DrawEntry = { telegramUserId: number; tickets: number };
export type DrawParticipant = { code: string; tickets: number };
export type DrawResult = {
  seedHash: string;
  totalTickets: number;
  participants: DrawParticipant[];
  winners: Array<DrawParticipant & { place: number }>;
};

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

export function seedHash(seed: string): string {
  return sha256(seed);
}

export function participantCode(seed: string, telegramUserId: number): string {
  return sha256(`nm-advent:${seed}:${telegramUserId}`).slice(0, 12);
}

/**
 * Детерминированный выбор: участники по коду, i-й победитель — число sha256(seed:i) по модулю
 * оставшихся билетов, вес = билеты. Один человек — один приз (победитель выбывает).
 */
export function runDraw(seed: string, entries: readonly DrawEntry[], winnersCount: number): DrawResult {
  if (!/^[0-9a-f]{64}$/.test(seed)) throw new Error('seed must be 64 hex chars');
  const participants = entries
    .filter((e) => Number.isInteger(e.tickets) && e.tickets > 0 && Number.isInteger(e.telegramUserId) && e.telegramUserId > 0)
    .map((e) => ({ code: participantCode(seed, e.telegramUserId), tickets: e.tickets }))
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  const totalTickets = participants.reduce((n, p) => n + p.tickets, 0);
  const pool = [...participants];
  const winners: DrawResult['winners'] = [];
  for (let i = 0; i < winnersCount && pool.length > 0; i += 1) {
    const remaining = pool.reduce((n, p) => n + p.tickets, 0);
    const pick = Number(BigInt(`0x${sha256(`${seed}:${i}`)}`) % BigInt(remaining));
    let acc = 0;
    let index = 0;
    for (; index < pool.length; index += 1) {
      acc += (pool[index] as DrawParticipant).tickets;
      if (pick < acc) break;
    }
    const [winner] = pool.splice(index, 1);
    if (winner) winners.push({ ...winner, place: i + 1 });
  }
  return { seedHash: seedHash(seed), totalTickets, participants, winners };
}
