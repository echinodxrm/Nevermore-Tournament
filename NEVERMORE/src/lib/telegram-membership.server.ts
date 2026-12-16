import 'server-only';
import { getServerEnv } from '@/config/env.config';
import { getDb } from '@/lib/database.client';
import { logger } from '@/lib/app-logger.logger';

/**
 * Проверка подписки на канал (getChatMember) для адвента на сайте. Исключение из правила
 * «сайт не вызывает Telegram API»: вызов только читающий, синхронный ответ нужен человеку
 * сейчас, а не через очередь. Результат кэшируется в tg_membership_cache (общий с ботом):
 * подписан — 10 минут, не подписан — 30 секунд (человек мог только что подписаться).
 * Бот должен быть администратором канала, иначе Telegram не отдаёт участников.
 */
const MEMBER_STATUSES = new Set(['creator', 'administrator', 'member']);
const TTL_MEMBER_MS = 10 * 60_000;
const TTL_NOT_MEMBER_MS = 30_000;

export type MembershipCheck = { chatId: number; member: boolean; error?: 'bot_not_admin' | 'unavailable' };

async function cached(chatId: number, userId: number): Promise<boolean | null> {
  const { data } = await getDb()
    .from('tg_membership_cache')
    .select('is_member, checked_at')
    .eq('chat_id', chatId)
    .eq('telegram_user_id', userId)
    .maybeSingle();
  if (!data) return null;
  const row = data as { is_member: boolean; checked_at: string };
  const age = Date.now() - new Date(row.checked_at).getTime();
  return age < (row.is_member ? TTL_MEMBER_MS : TTL_NOT_MEMBER_MS) ? row.is_member : null;
}

export async function checkMembership(chatId: number, userId: number): Promise<MembershipCheck> {
  const hit = await cached(chatId, userId);
  if (hit !== null) return { chatId, member: hit };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${getServerEnv().TELEGRAM_BOT_TOKEN}/getChatMember`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, user_id: userId }),
      signal: controller.signal,
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; result?: { status?: string; is_member?: boolean }; description?: string } | null;
    if (!body?.ok) {
      const description = (body?.description ?? '').toLowerCase();
      // «user not found» — человек ни разу не был в канале: это просто «не подписан»
      if (description.includes('user not found') || description.includes('participant_id_invalid')) {
        await store(chatId, userId, false, 'left');
        return { chatId, member: false };
      }
      logger.warn('membership.check_failed', { chat_id: chatId, http: res.status, description: body?.description?.slice(0, 120) });
      return { chatId, member: false, error: description.includes('not enough rights') || description.includes('member list is inaccessible') ? 'bot_not_admin' : 'unavailable' };
    }
    const status = body.result?.status ?? 'left';
    const member = MEMBER_STATUSES.has(status) || (status === 'restricted' && body.result?.is_member === true);
    await store(chatId, userId, member, status);
    return { chatId, member };
  } catch (error) {
    logger.warn('membership.check_error', { chat_id: chatId, error });
    return { chatId, member: false, error: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

async function store(chatId: number, userId: number, member: boolean, status: string): Promise<void> {
  const { error } = await getDb()
    .from('tg_membership_cache')
    .upsert({ chat_id: chatId, telegram_user_id: userId, is_member: member, status: status.slice(0, 32), checked_at: new Date().toISOString() }, { onConflict: 'chat_id,telegram_user_id' });
  if (error) logger.warn('membership.cache_failed', { code: error.code });
}

/**
 * Администратор ли человек в чате (для выбора чата в панели). Тот же читающий вызов
 * getChatMember; результат держится в памяти 5 минут.
 */
const adminCache = new Map<string, { admin: boolean; at: number }>();

export async function isChatAdmin(chatId: number, userId: number): Promise<boolean> {
  const key = `${chatId}:${userId}`;
  const hit = adminCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.admin;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${getServerEnv().TELEGRAM_BOT_TOKEN}/getChatMember`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, user_id: userId }),
      signal: controller.signal,
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; result?: { status?: string } } | null;
    const admin = Boolean(body?.ok && (body.result?.status === 'administrator' || body.result?.status === 'creator'));
    adminCache.set(key, { admin, at: Date.now() });
    if (adminCache.size > 5000) adminCache.clear();
    return admin;
  } catch (error) {
    logger.warn('telegram.admin_check_error', { chat_id: chatId, error });
    return false;
  } finally {
    clearTimeout(timer);
  }
}
