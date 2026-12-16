import type { TelegramApi } from '../telegram/telegram-api.client.ts';

/**
 * SEC-13: команды управления работают, только если отправитель — администратор чата.
 * getChatMember — служебный запрос с отдельным лимитом; результат кэшируется на 60 с.
 */
export class ChatAdminCheck {
  private readonly api: TelegramApi;
  private readonly cache = new Map<string, { admin: boolean; at: number }>();
  private readonly ttlMs: number;

  constructor(api: TelegramApi, ttlMs = 60_000) {
    this.api = api;
    this.ttlMs = ttlMs;
  }

  async isAdmin(chatId: number, userId: number): Promise<boolean> {
    const key = `${chatId}:${userId}`;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < this.ttlMs) return cached.admin;
    const res = await this.api.service<{ status: string }>('getChatMember', { chat_id: chatId, user_id: userId });
    const admin = res.ok && (res.result.status === 'creator' || res.result.status === 'administrator');
    this.cache.set(key, { admin, at: Date.now() });
    if (this.cache.size > 10_000) this.cache.clear();
    return admin;
  }
}
