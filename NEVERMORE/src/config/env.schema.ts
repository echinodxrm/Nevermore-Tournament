import { z } from 'zod';

/**
 * SEC-19. Схема окружения сайта. Проверяется при старте сервера (instrumentation.ts):
 * без критичных переменных приложение не запускается и пишет понятную ошибку.
 */
const booleanFromEnv = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const intFromEnv = (def: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === '') return def;
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `ожидается целое число ${min}–${max}` });
        return z.NEVER;
      }
      return n;
    });

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_BASE_URL: z.string().url().refine((v) => !v.endsWith('/'), 'без завершающего «/»'),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, 'ключ service_role слишком короткий'),
  SESSION_SECRET: z.string().min(32, 'минимум 32 символа случайной строки'),
  INTERNAL_API_SECRET: z.string().min(32, 'минимум 32 символа случайной строки'),
  TELEGRAM_BOT_TOKEN: z.string().regex(/^\d{5,12}:[A-Za-z0-9_-]{30,64}$/, 'формат 123456:ABC…'),
  TELEGRAM_BOT_USERNAME: z.string().regex(/^[A-Za-z0-9_]{5,32}$/, 'имя бота без @'),
  TMA_SHORT_NAME: z.string().regex(/^[A-Za-z0-9_]{3,30}$/).optional().or(z.literal('').transform(() => undefined)),
  /** Куда писать организаторам, которые хотят на площадку (кнопка на /organizers). Только https, например https://t.me/username */
  PUBLIC_CONTACT_URL: z
    .string()
    .url()
    .refine((v) => v.startsWith('https://'), 'только https://')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  TMA_INITDATA_MAX_AGE_SECONDS: intFromEnv(3600, 60, 86400),
  TMA_SESSION_TTL_SECONDS: intFromEnv(1800, 300, 86400),
  SESSION_TTL_HOURS: intFromEnv(168, 1, 720),
  TRUST_PROXY_HEADERS: booleanFromEnv,
  GEMINI_API_KEY: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  // Картинка итогов через Claude: ключ API Anthropic, модель и уровень effort
  ANTHROPIC_API_KEY: z.string().optional().or(z.literal('').transform(() => undefined)),
  ANTHROPIC_MODEL: z.string().regex(/^claude-[a-z0-9-]+$/).default('claude-haiku-5-5'),
  ANTHROPIC_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
  ANTHROPIC_VERSION: z.string().default('2026-10-21'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvValidationError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`Неверная конфигурация окружения:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

/** Разбор окружения. Сообщения содержат имена переменных, но никогда их значения. */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new EnvValidationError(issues);
  }
  if (result.data.SESSION_SECRET === result.data.INTERNAL_API_SECRET) {
    throw new EnvValidationError(['SESSION_SECRET и INTERNAL_API_SECRET должны различаться']);
  }
  return result.data;
}
