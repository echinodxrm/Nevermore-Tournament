import { z } from 'zod';

/** SEC-19: окружение бота проверяется при старте; при ошибке — понятный список переменных, без значений. */
const int = (min: number, max: number, def: number) => z.coerce.number().int().min(min).max(max).default(def);

export const botEnvSchema = z
  .object({
    TELEGRAM_BOT_TOKEN: z.string().regex(/^\d{5,12}:[A-Za-z0-9_-]{30,}$/, 'формат токена BotFather'),
    TELEGRAM_BOT_USERNAME: z.string().regex(/^[A-Za-z0-9_]{5,32}$/, 'имя бота без @'),
    BOT_MODE: z.enum(['polling', 'webhook']).default('polling'),
    TELEGRAM_WEBHOOK_SECRET: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/).optional().or(z.literal('').transform(() => undefined)),
    BOT_WEBHOOK_URL: z.string().url().startsWith('https://').optional().or(z.literal('').transform(() => undefined)),
    BOT_WEBHOOK_PORT: int(1, 65535, 8080),
    NEXT_PUBLIC_SUPABASE_URL: z.string().url().transform((v) => v.replace(/\/+$/, '')),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
    APP_BASE_URL: z.string().url().transform((v) => v.replace(/\/+$/, '')),
    INTERNAL_API_SECRET: z.string().min(32).optional().or(z.literal('').transform(() => undefined)),
    TMA_SHORT_NAME: z.string().regex(/^[A-Za-z0-9_]{3,64}$/).default('app'),
    WORKER_CONCURRENCY: int(1, 4, 1),
    BOT_GLOBAL_RATE_PER_SEC: int(1, 30, 20),
    BOT_CHAT_MIN_INTERVAL_MS: int(0, 60_000, 1100),
    BOT_GROUP_MAX_PER_MINUTE: int(1, 20, 20),
    BOT_JITTER_MAX_MS: int(0, 60_000, 5000),
    BOT_HTTP_TIMEOUT_MS: int(2000, 60_000, 15_000),
    BOT_MAX_ATTEMPTS: int(1, 20, 8),
    BOT_HEALTH_PORT: int(0, 65535, 8081),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    // Оплаты слотов → Google Sheets: JSON ключа сервисного аккаунта (как есть или в base64). Пусто — выключено.
    GOOGLE_SERVICE_ACCOUNT_JSON: z.string().max(10_000).optional().or(z.literal('').transform(() => undefined)),
    // Ежедневный бэкап базы: час запуска по МСК, папка на компьютере бота, отправка владельцу в Telegram
    BACKUP_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
    BACKUP_HOUR_MSK: int(0, 23, 5),
    BACKUP_DIR: z.string().max(500).optional().or(z.literal('').transform(() => undefined)),
    BACKUP_KEEP_DAYS: int(1, 365, 14),
    BACKUP_SEND_TELEGRAM: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
    // Кому слать файл: Telegram ID через запятую. Пусто — владельцам платформы с привязанным Telegram.
    BACKUP_TELEGRAM_IDS: z
      .string()
      .regex(/^\s*\d{3,15}(\s*,\s*\d{3,15})*\s*$/, 'числа через запятую')
      .optional()
      .or(z.literal('').transform(() => undefined)),
  })
  .superRefine((v, ctx) => {
    if (v.BOT_MODE === 'webhook') {
      if (!v.TELEGRAM_WEBHOOK_SECRET) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['TELEGRAM_WEBHOOK_SECRET'], message: 'обязателен в режиме webhook' });
      if (!v.BOT_WEBHOOK_URL) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['BOT_WEBHOOK_URL'], message: 'обязателен в режиме webhook' });
    }
  });

export type BotEnv = z.infer<typeof botEnvSchema>;

export function parseBotEnv(source: Record<string, string | undefined>): { ok: true; env: BotEnv } | { ok: false; issues: string[] } {
  const parsed = botEnvSchema.safeParse(source);
  if (parsed.success) return { ok: true, env: parsed.data };
  return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`) };
}
