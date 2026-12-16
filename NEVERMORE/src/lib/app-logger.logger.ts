/**
 * 9.4. Структурные JSON-логи без секретов. Поля с чувствительными именами вырезаются рекурсивно.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|service_?role|api_?key|init_?data|hash|room_?password|signature/i;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth]';
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string' && value.length > 2000) return `${value.slice(0, 2000)}…`;
    return value;
  }
  // Несколько кадров стека — чтобы по коду ошибки из интерфейса найти место сбоя
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack?.split('\n').slice(1, 6).map((l) => l.trim()) };
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
  return out;
}

function currentLevel(): Level {
  const raw = process.env.LOG_LEVEL;
  return raw === 'debug' || raw === 'warn' || raw === 'error' ? raw : 'info';
}

function write(level: Level, event: string, fields?: Record<string, unknown>): void {
  if (ORDER[level] < ORDER[currentLevel()]) return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...(fields ? (redact(fields) as object) : {}) });
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = {
  debug: (event: string, fields?: Record<string, unknown>) => write('debug', event, fields),
  info: (event: string, fields?: Record<string, unknown>) => write('info', event, fields),
  warn: (event: string, fields?: Record<string, unknown>) => write('warn', event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write('error', event, fields),
};
