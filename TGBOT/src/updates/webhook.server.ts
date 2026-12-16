import { createServer, type Server } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import type { TelegramApi } from '../telegram/telegram-api.client.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { ALLOWED_UPDATES } from './polling.runner.ts';

/**
 * Webhook (6.1, по выбору BOT_MODE=webhook): Telegram присылает заголовок
 * X-Telegram-Bot-Api-Secret-Token, он сверяется за постоянное время. Тело — до 1 МБ.
 * Ответ 200 отдаётся сразу, обработка идёт в очереди обновлений по порядку.
 */
const MAX_BODY = 1024 * 1024;
export const WEBHOOK_PATH = '/telegram/webhook';

function sameSecret(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function startWebhook(options: {
  api: TelegramApi;
  url: string;
  secret: string;
  port: number;
  handle: (update: unknown) => Promise<void>;
}): Promise<Server> {
  let chain: Promise<void> = Promise.resolve();
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== WEBHOOK_PATH) {
      res.writeHead(404).end();
      return;
    }
    if (!sameSecret(req.headers['x-telegram-bot-api-secret-token'] as string | undefined, options.secret)) {
      res.writeHead(401).end();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        res.writeHead(413).end();
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      res.writeHead(200).end();
      let update: unknown;
      try {
        update = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return;
      }
      chain = chain.then(() => options.handle(update)).catch((error: unknown) => logger.error('webhook.handle_failed', { error }));
    });
  });
  await new Promise<void>((resolve) => server.listen(options.port, resolve));
  const set = await options.api.service('setWebhook', {
    url: `${options.url.replace(/\/+$/, '')}${WEBHOOK_PATH}`,
    secret_token: options.secret,
    allowed_updates: ALLOWED_UPDATES,
    drop_pending_updates: false,
  });
  if (!set.ok) throw new Error(`setWebhook failed: ${set.failure.kind}`);
  logger.info('webhook.started', { port: options.port });
  return server;
}
