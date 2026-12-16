import type { SupabaseClient } from '@supabase/supabase-js';
import type { TelegramApi } from '../telegram/telegram-api.client.ts';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * Подписка на обязательные каналы адвента. Кэш общий с сайтом (tg_membership_cache):
 * подписан — 10 минут, не подписан — 30 секунд. Бот должен быть администратором канала.
 */
const MEMBER = new Set(['creator', 'administrator', 'member']);
const TTL_MEMBER_MS = 10 * 60_000;
const TTL_NOT_MEMBER_MS = 30_000;

export type MembershipResult = { member: boolean; error?: 'unavailable' };

export class ChatMembership {
  private readonly api: TelegramApi;
  private readonly db: SupabaseClient;

  constructor(api: TelegramApi, db: SupabaseClient) {
    this.api = api;
    this.db = db;
  }

  /**
   * ttlMs — для /proof короче (ТЗ: кэш около минуты). recheckNegative — «не подписан» из кэша
   * не доверяем: игрок только что подписался и прислал заявку снова — проверяем заново.
   */
  async check(chatId: number, userId: number, ttlMs?: number, opts: { recheckNegative?: boolean } = {}): Promise<MembershipResult> {
    const { data } = await this.db.from('tg_membership_cache').select('is_member, checked_at').eq('chat_id', chatId).eq('telegram_user_id', userId).maybeSingle();
    if (data) {
      const row = data as { is_member: boolean; checked_at: string };
      const fresh = Date.now() - new Date(row.checked_at).getTime() < Math.min(ttlMs ?? Infinity, row.is_member ? TTL_MEMBER_MS : TTL_NOT_MEMBER_MS);
      if (fresh && (row.is_member || !opts.recheckNegative)) return { member: row.is_member };
    }
    const res = await this.api.service<{ status: string; is_member?: boolean }>('getChatMember', { chat_id: chatId, user_id: userId }, 5000);
    if (!res.ok) {
      const d = res.failure.description.toLowerCase();
      if (d.includes('user not found') || d.includes('participant_id_invalid')) return this.store(chatId, userId, false, 'left');
      logger.warn('membership.check_failed', { chat_id: chatId, kind: res.failure.kind });
      return { member: false, error: 'unavailable' };
    }
    const member = MEMBER.has(res.result.status) || (res.result.status === 'restricted' && res.result.is_member === true);
    return this.store(chatId, userId, member, res.result.status);
  }

  /** Пришло обновление «подписался/вступил» — кэш сразу знает, что человек в канале. */
  async markMember(chatId: number, userId: number, status: string): Promise<void> {
    await this.store(chatId, userId, MEMBER.has(status) || status === 'restricted', status);
  }

  private async store(chatId: number, userId: number, member: boolean, status: string): Promise<MembershipResult> {
    const { error } = await this.db
      .from('tg_membership_cache')
      .upsert({ chat_id: chatId, telegram_user_id: userId, is_member: member, status: status.slice(0, 32), checked_at: new Date().toISOString() }, { onConflict: 'chat_id,telegram_user_id' });
    if (error) logger.warn('membership.cache_failed', { code: error.code });
    return { member };
  }
}
