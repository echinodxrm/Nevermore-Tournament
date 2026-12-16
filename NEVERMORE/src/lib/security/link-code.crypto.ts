import { createHash, randomInt } from 'node:crypto';

/**
 * SEC-14. Одноразовый код привязки Telegram-аккаунта организатора.
 * 8 символов без похожих букв/цифр (≈40 бит), срок 10 минут, в БД только SHA-256.
 * Бот нормализует ввод так же: регистр и разделители не важны.
 */
export const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const LINK_CODE_LENGTH = 8;
export const LINK_CODE_TTL_SECONDS = 600;

export function generateLinkCode(): string {
  let code = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i += 1) code += LINK_CODE_ALPHABET[randomInt(LINK_CODE_ALPHABET.length)];
  return code;
}

export function formatLinkCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** null — ввод не похож на код (бот отвечает «неверный код», не обращаясь к БД). */
export function normalizeLinkCode(input: string): string | null {
  const cleaned = input.toUpperCase().replace(/[\s-]/g, '');
  if (cleaned.length !== LINK_CODE_LENGTH) return null;
  for (const ch of cleaned) if (!LINK_CODE_ALPHABET.includes(ch)) return null;
  return cleaned;
}

export function hashLinkCode(normalized: string): string {
  return createHash('sha256').update(`nm-link:${normalized}`, 'utf8').digest('hex');
}
