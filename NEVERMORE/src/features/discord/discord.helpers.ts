/**
 * Discord: проверка адреса вебхука (защита от SSRF — только домены Discord и путь вебхука),
 * маска для интерфейса и перевод HTML Telegram в markdown Discord. Чистый модуль.
 */

export const DISCORD_WEBHOOK_RE = /^https:\/\/(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/[0-9]{5,30}\/[A-Za-z0-9_-]{20,100}$/;

export function isDiscordWebhook(url: string): boolean {
  return DISCORD_WEBHOOK_RE.test(url.trim());
}

/** Адрес вебхука — секрет: в интерфейсе виден только id и хвост токена. */
export function maskWebhook(url: string): string {
  const m = url.match(/\/api\/webhooks\/([0-9]+)\/([A-Za-z0-9_-]+)$/);
  if (!m) return '••••';
  const token = m[2] as string;
  return `…/webhooks/${m[1]}/••••${token.slice(-4)}`;
}

/** <b>…</b> → **…**, сущности → символы, прочие теги убираются; @everyone не срабатывает. */
export function htmlToDiscord(html: string, limit = 2000): string {
  const text = html
    .replace(/<b>/g, '**')
    .replace(/<\/b>/g, '**')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/@(everyone|here)/g, '@​$1');
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}
