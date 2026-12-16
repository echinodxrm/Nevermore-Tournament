import type { TelegramApi } from '../telegram/telegram-api.client.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { sleep } from '../lib/database.client.ts';

/**
 * Long polling (6.1, режим по умолчанию). Перед стартом webhook снимается, чтобы polling
 * и webhook не работали одновременно. Обновления обрабатываются по одному, по порядку.
 */
// chat_member приходит только туда, где бот администратор (каналы пруфов, чаты турнира)
export const ALLOWED_UPDATES = ['message', 'callback_query', 'my_chat_member', 'chat_member'];

export async function runPolling(api: TelegramApi, handle: (update: unknown) => Promise<void>, signal: AbortSignal, onPoll: () => void): Promise<void> {
  const del = await api.service('deleteWebhook', { drop_pending_updates: false });
  if (!del.ok) logger.warn('polling.delete_webhook_failed', { kind: del.failure.kind });
  let offset = 0;
  while (!signal.aborted) {
    const res = await api.call<Array<{ update_id: number }>>('getUpdates', { offset, timeout: 25, allowed_updates: ALLOWED_UPDATES }, 35_000);
    onPoll();
    if (!res.ok) {
      if (res.failure.kind === 'rate_limited') await sleep(res.failure.retryAfterSec * 1000, signal);
      else if (res.failure.kind === 'unauthorized') {
        logger.error('polling.unauthorized');
        await sleep(30_000, signal);
      } else await sleep(2000, signal);
      continue;
    }
    for (const update of res.result) {
      offset = Math.max(offset, update.update_id + 1);
      await handle(update);
    }
  }
}
