/**
 * Рассылки: текст и лимиты (SEC-29). Чистый модуль.
 * Пользовательский текст экранируется: в Telegram уходит parse_mode HTML.
 */

export type BroadcastAudience = 'tournament' | 'stage' | 'group' | 'platform';

export const BROADCAST_LIMITS = {
  organizer: { perBroadcast: 300, perDay: 1000, broadcastsPerDay: 5 },
  owner: { perBroadcast: 5000, perDay: 20000, broadcastsPerDay: 10 },
} as const;

export const BROADCAST_TEXT_MAX = 3000;

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function buildBroadcastMessage(title: string, text: string): string {
  return `📣 <b>${escapeHtml(title)}</b>\n\n${escapeHtml(text.trim())}`;
}

export const BROADCAST_KEYBOARD = [[{ text: '🔕 Не присылать рассылки', callback_data: 'bc:off' }]];

export const BROADCAST_ERRORS: Record<string, string> = {
  no_recipients: 'Некому отправить: у капитанов нет привязанного Telegram, они не нажимали /start в боте или выключили рассылки',
  too_many_recipients: 'Слишком много получателей для одной рассылки — сузьте аудиторию (стадия или группа)',
  daily_broadcasts: 'Лимит рассылок на сутки исчерпан',
  daily_recipients: 'Лимит получателей на сутки исчерпан',
};
