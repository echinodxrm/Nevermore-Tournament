import { createHash } from 'node:crypto';

/**
 * SEC-14. Тот же алгоритм, что у сайта (NEVERMORE/src/lib/security/link-code.crypto.ts):
 * 8 символов без похожих букв, регистр и дефисы не важны, в БД ищется SHA-256("nm-link:" + код).
 */
export const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const LINK_CODE_LENGTH = 8;

export function normalizeLinkCode(input: string): string | null {
  const cleaned = input.toUpperCase().replace(/[\s-]/g, '');
  if (cleaned.length !== LINK_CODE_LENGTH) return null;
  for (const ch of cleaned) if (!LINK_CODE_ALPHABET.includes(ch)) return null;
  return cleaned;
}

export function hashLinkCode(normalized: string): string {
  return createHash('sha256').update(`nm-link:${normalized}`, 'utf8').digest('hex');
}
