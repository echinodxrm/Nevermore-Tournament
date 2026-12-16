/**
 * 9.4. JSON-логи без секретов: поля с чувствительными именами вырезаются рекурсивно,
 * токен бота дополнительно маскируется в любых строках (например, в URL ошибок fetch).
 */
type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|service_?role|api_?key|hash|room_?password|signature|text/i;
const BOT_TOKEN = /\d{5,12}:[A-Za-z0-9_-]{30,}/g;

let minLevel: Level = 'info';
export function setLogLevel(level: Level): void {
  minLevel = level;
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth]';
  if (typeof value === 'string') return value.replace(BOT_TOKEN, '[bot-token]').slice(0, 2000);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Error) return { name: value.name, message: String(redact(value.message, depth + 1)) };
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
  return out;
}

function write(level: Level, event: string, fields?: Record<string, unknown>): void {
  if (ORDER[level] < ORDER[minLevel]) return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, app: 'tgbot', event, ...(fields ? (redact(fields) as object) : {}) });
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = {
  debug: (event: string, fields?: Record<string, unknown>) => write('debug', event, fields),
  info: (event: string, fields?: Record<string, unknown>) => write('info', event, fields),
  warn: (event: string, fields?: Record<string, unknown>) => write('warn', event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write('error', event, fields),
};
