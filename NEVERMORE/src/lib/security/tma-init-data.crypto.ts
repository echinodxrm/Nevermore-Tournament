import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/**
 * SEC-21. Проверка initData Telegram Mini App по алгоритму Telegram:
 *   secret_key = HMAC_SHA256(key = "WebAppData", data = bot_token)
 *   hash       = hex(HMAC_SHA256(key = secret_key, data = data_check_string))
 * data_check_string — все поля кроме `hash`, отсортированные по ключу, `key=value` через "\n".
 * initDataUnsafe на клиенте никогда не считается доверенным: права определяются по результату этой функции.
 */
export const INIT_DATA_MAX_LENGTH = 4096;
const FUTURE_SKEW_SECONDS = 60;

const telegramUserSchema = z.object({
  id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  first_name: z.string().max(256).default(''),
  last_name: z.string().max(256).optional(),
  username: z.string().regex(/^[A-Za-z0-9_]{4,32}$/).optional(),
  language_code: z.string().max(16).optional(),
  is_premium: z.boolean().optional(),
  allows_write_to_pm: z.boolean().optional(),
  photo_url: z.string().url().max(512).optional(),
});

export type VerifiedTelegramUser = {
  id: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
  languageCode: string | null;
};

export type VerifiedInitData = {
  user: VerifiedTelegramUser;
  authDate: number;
  startParam: string | null;
  queryId: string | null;
};

export type InitDataFailure = 'empty' | 'too_long' | 'malformed' | 'no_hash' | 'bad_hash' | 'expired' | 'from_future' | 'no_user';

export type InitDataResult = { ok: true; data: VerifiedInitData } | { ok: false; reason: InitDataFailure };

/** start_param: до 64 символов A–Z a–z 0–9 _ - (SEC-23). Иначе параметр игнорируется. */
export const START_PARAM_FORMAT = /^[A-Za-z0-9_-]{1,64}$/;

export function buildDataCheckString(params: URLSearchParams): string {
  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort((a, b) => {
    const ka = a.slice(0, a.indexOf('='));
    const kb = b.slice(0, b.indexOf('='));
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  return pairs.join('\n');
}

export function computeInitDataHash(dataCheckString: string, botToken: string): string {
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  return createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
}

export function verifyInitData(
  raw: string,
  options: { botToken: string; maxAgeSeconds: number; nowSeconds?: number },
): InitDataResult {
  if (!raw) return { ok: false, reason: 'empty' };
  if (raw.length > INIT_DATA_MAX_LENGTH) return { ok: false, reason: 'too_long' };

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length) return { ok: false, reason: 'malformed' };

  const hash = params.get('hash');
  if (!hash) return { ok: false, reason: 'no_hash' };
  if (!/^[0-9a-f]{64}$/.test(hash)) return { ok: false, reason: 'bad_hash' };

  const expected = Buffer.from(computeInitDataHash(buildDataCheckString(params), options.botToken), 'hex');
  const actual = Buffer.from(hash, 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: 'bad_hash' };

  const authDateRaw = params.get('auth_date');
  if (!authDateRaw || !/^\d{1,12}$/.test(authDateRaw)) return { ok: false, reason: 'malformed' };
  const authDate = Number(authDateRaw);
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (authDate - now > FUTURE_SKEW_SECONDS) return { ok: false, reason: 'from_future' };
  if (now - authDate > options.maxAgeSeconds) return { ok: false, reason: 'expired' };

  const userRaw = params.get('user');
  if (!userRaw) return { ok: false, reason: 'no_user' };
  let userJson: unknown;
  try {
    userJson = JSON.parse(userRaw);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const user = telegramUserSchema.safeParse(userJson);
  if (!user.success) return { ok: false, reason: 'no_user' };

  const startParamRaw = params.get('start_param');
  return {
    ok: true,
    data: {
      user: {
        id: user.data.id,
        firstName: user.data.first_name,
        lastName: user.data.last_name ?? null,
        username: user.data.username ?? null,
        languageCode: user.data.language_code ?? null,
      },
      authDate,
      startParam: startParamRaw && START_PARAM_FORMAT.test(startParamRaw) ? startParamRaw : null,
      queryId: params.get('query_id'),
    },
  };
}
