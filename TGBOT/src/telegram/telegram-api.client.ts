import { classifyApiError, type ApiErrorBody, type TelegramFailure } from './telegram-errors.policy.ts';
import { TokenBucket } from '../queue/rate-limiter.policy.ts';
import { sleep } from '../lib/database.client.ts';

/**
 * Тонкий клиент Bot API на fetch (Node 22). Вызовы очереди идут через call() без повторов —
 * паузы и ретраи делает только воркер (6.13). Служебные запросы (getChatMember, getMe,
 * answerCallbackQuery, setMyCommands) — через service(): свой лимит частоты и один повтор при 429.
 */
export type ApiResult<T> = { ok: true; result: T } | { ok: false; failure: TelegramFailure };

export type TelegramApiOptions = { token: string; timeoutMs: number; serviceRatePerSec?: number; baseUrl?: string };

export class TelegramApi {
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;
  private readonly serviceBucket: TokenBucket;

  constructor(options: TelegramApiOptions) {
    this.token = options.token;
    this.timeoutMs = options.timeoutMs;
    this.baseUrl = options.baseUrl ?? 'https://api.telegram.org';
    this.serviceBucket = new TokenBucket(options.serviceRatePerSec ?? 10, options.serviceRatePerSec ?? 10, Date.now());
  }

  async call<T>(method: string, params: Record<string, unknown>, timeoutMs = this.timeoutMs): Promise<ApiResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let sent = false;
    try {
      const response = await fetch(`${this.baseUrl}/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: controller.signal,
      });
      sent = true;
      let body: ({ ok?: boolean; result?: T } & ApiErrorBody) | null = null;
      try {
        body = (await response.json()) as { ok?: boolean; result?: T } & ApiErrorBody;
      } catch {
        body = null;
      }
      if (response.ok && body?.ok === true) return { ok: true, result: body.result as T };
      return { ok: false, failure: classifyApiError(response.status, body) };
    } catch (error) {
      // Таймаут после отправки запроса — исход неизвестен (сообщение могло дойти)
      const aborted = controller.signal.aborted;
      const description = aborted ? 'timeout' : error instanceof Error ? error.message.slice(0, 200) : 'network error';
      return { ok: false, failure: { kind: 'network', uncertain: aborted || sent, status: null, description } };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Файл из Telegram (чек оплаты): getFile → скачивание, не больше maxBytes. Токен в логи не попадает. */
  async downloadFile(fileId: string, maxBytes = 10 * 1024 * 1024): Promise<Uint8Array | null> {
    const info = await this.service<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
    if (!info.ok || !info.result.file_path || (info.result.file_size ?? 0) > maxBytes) return null;
    try {
      const res = await fetch(`${this.baseUrl}/file/bot${this.token}/${info.result.file_path}`, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!res.ok) return null;
      const bytes = new Uint8Array(await res.arrayBuffer());
      return bytes.byteLength <= maxBytes ? bytes : null;
    } catch {
      return null;
    }
  }

  /** Отправка файла (бэкап) multipart-запросом. До 50 МБ — лимит Bot API. */
  async sendDocument(chatId: number, fileName: string, bytes: Uint8Array, caption: string, timeoutMs = 120_000): Promise<ApiResult<{ message_id: number }>> {
    const form = new FormData();
    form.set('chat_id', String(chatId));
    form.set('caption', caption.slice(0, 1024));
    form.set('parse_mode', 'HTML');
    form.set('document', new Blob([bytes], { type: 'application/gzip' }), fileName);
    try {
      const response = await fetch(`${this.baseUrl}/bot${this.token}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
      const body = (await response.json().catch(() => null)) as ({ ok?: boolean; result?: { message_id: number } } & ApiErrorBody) | null;
      if (response.ok && body?.ok === true) return { ok: true, result: body.result as { message_id: number } };
      return { ok: false, failure: classifyApiError(response.status, body) };
    } catch (error) {
      return { ok: false, failure: { kind: 'network', uncertain: true, status: null, description: error instanceof Error ? error.message.slice(0, 200) : 'network error' } };
    }
  }

  async service<T>(method: string, params: Record<string, unknown>, timeoutMs = this.timeoutMs): Promise<ApiResult<T>> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let wait = this.serviceBucket.tryTake(Date.now());
      while (wait > 0) {
        await sleep(wait);
        wait = this.serviceBucket.tryTake(Date.now());
      }
      const res = await this.call<T>(method, params, timeoutMs);
      if (res.ok || res.failure.kind !== 'rate_limited' || attempt === 1) return res;
      await sleep(res.failure.retryAfterSec * 1000);
    }
    return { ok: false, failure: { kind: 'network', uncertain: false, status: null, description: 'unreachable' } };
  }
}
