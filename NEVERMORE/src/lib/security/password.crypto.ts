import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * SEC-1. Пароли: scrypt с фиксированными параметрами, формат `salt:hash` (hex).
 * Параметры менять только вместе с миграцией формата (иначе старые хэши не проверятся).
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const SCRYPT_PARAMS = Object.freeze({ N: 16384, r: 8, p: 1, keyLength: 64, saltBytes: 16, maxmem: 64 * 1024 * 1024 });

const HASH_FORMAT = /^[0-9a-f]{32}:[0-9a-f]{128}$/;

// Хэш-«пустышка» для выравнивания времени ответа, когда пользователя нет (SEC-3)
const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

function deriveKey(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize('NFKC'),
      Buffer.from(saltHex, 'hex'),
      SCRYPT_PARAMS.keyLength,
      { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, maxmem: SCRYPT_PARAMS.maxmem },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export function isPasswordLengthValid(password: string): boolean {
  const length = [...password].length;
  return length >= PASSWORD_MIN_LENGTH && length <= PASSWORD_MAX_LENGTH;
}

export async function hashPassword(password: string): Promise<string> {
  if (!isPasswordLengthValid(password)) {
    throw new RangeError(`Пароль должен быть от ${PASSWORD_MIN_LENGTH} до ${PASSWORD_MAX_LENGTH} символов`);
  }
  const salt = randomBytes(SCRYPT_PARAMS.saltBytes).toString('hex');
  const key = await deriveKey(password, salt);
  return `${salt}:${key.toString('hex')}`;
}

export function isPasswordHashFormat(stored: string): boolean {
  return HASH_FORMAT.test(stored);
}

/** Проверка пароля. При `stored === null` выполняется холостой расчёт, чтобы время ответа не выдавало, есть ли пользователь. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const candidate = stored && HASH_FORMAT.test(stored) ? stored : DUMMY_HASH;
  const [salt, expectedHex] = candidate.split(':') as [string, string];
  const probe = password.length > PASSWORD_MAX_LENGTH * 4 ? password.slice(0, PASSWORD_MAX_LENGTH * 4) : password;
  const derived = await deriveKey(probe, salt);
  const expected = Buffer.from(expectedHex, 'hex');
  const equal = derived.length === expected.length && timingSafeEqual(derived, expected);
  return equal && candidate !== DUMMY_HASH;
}
