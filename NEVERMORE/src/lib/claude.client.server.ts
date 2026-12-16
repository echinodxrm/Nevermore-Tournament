import 'server-only';
import { getServerEnv } from '@/config/env.config';

/**
 * Запрос к Claude Messages API (модель и effort — из env: по умолчанию claude-haiku-5-5, low).
 * Ключ только в env сайта; в логи не попадают ни ключ, ни текст запроса.
 */
export function claudeAvailable(): boolean {
  return Boolean(getServerEnv().ANTHROPIC_API_KEY);
}

export async function askClaude(input: {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxTokens: number;
  timeoutMs?: number;
}): Promise<string> {
  const env = getServerEnv();
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': env.ANTHROPIC_VERSION,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL,
      max_tokens: input.maxTokens,
      system: input.system,
      messages: input.messages,
      output_config: { effort: env.ANTHROPIC_EFFORT },
    }),
    signal: AbortSignal.timeout(input.timeoutMs ?? 60_000),
    cache: 'no-store',
  });
  const body = (await res.json().catch(() => null)) as { content?: Array<{ type: string; text?: string }>; error?: { type?: string } } | null;
  if (!res.ok) throw new Error(`claude_${res.status}:${body?.error?.type ?? 'error'}`);
  return (body?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
}

/** Первый JSON-объект из ответа модели (модель иногда оборачивает его в ```json). */
export function extractJsonObject(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1]! : text;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}
