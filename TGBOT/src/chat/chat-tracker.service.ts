import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgMessage, TgUser } from '../telegram/telegram-update.schemas.ts';
import { threadOf } from '../telegram/telegram-update.schemas.ts';
import { resumePendingProofs } from '../proof/proof.service.ts';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * Кого и что видел бот. ID игрока по @username нужен для проверки подписок: раньше игрок
 * должен был нажать «Старт», теперь бот запоминает каждого, кто пишет в чатах турнира или
 * подписывается на каналы, где бот администратор. Как только ID стал известен, отложенные
 * заявки с этим игроком досчитываются сами. Плюс названия тем форумов — для выбора в панели.
 */
const USER_TTL_MS = 10 * 60_000;
const TOPIC_TTL_MS = 30 * 60_000;

export class ChatTracker {
  private readonly users = new Map<number, { username: string | null; at: number }>();
  private readonly topics = new Map<string, { name: string | null; at: number }>();

  async seeUser(ctx: BotContext, user: TgUser | undefined, now = Date.now()): Promise<void> {
    if (!user || user.is_bot) return;
    const username = user.username ?? null;
    const prev = this.users.get(user.id);
    if (prev && prev.username === username && now - prev.at < USER_TTL_MS) return;
    this.users.set(user.id, { username, at: now });
    if (this.users.size > 50_000) this.users.clear();
    try {
      await ctx.data.touchTgUser(user, false);
      // Новый или сменившийся ник: возможно, кто-то ждал этого игрока в заявке
      if (username && prev?.username !== username) await resumePendingProofs(ctx, username);
    } catch (error) {
      logger.warn('tracker.user_failed', { error });
    }
  }

  async seeMessage(ctx: BotContext, m: TgMessage, now = Date.now()): Promise<void> {
    if (m.chat.type !== 'supergroup' && m.chat.type !== 'group') return;
    const thread = threadOf(m);
    ctx.messages.record(m.chat.id, thread, m.message_id, now);
    if (!m.chat.is_forum || !thread) return;
    const name = m.forum_topic_created?.name ?? m.forum_topic_edited?.name ?? m.reply_to_message?.forum_topic_created?.name ?? null;
    const closed = m.forum_topic_closed ? true : m.forum_topic_reopened ? false : undefined;
    const key = `${m.chat.id}:${thread}`;
    const prev = this.topics.get(key);
    if (closed === undefined && prev && (name === null || prev.name === name) && now - prev.at < TOPIC_TTL_MS) return;
    this.topics.set(key, { name: name ?? prev?.name ?? null, at: now });
    if (this.topics.size > 20_000) this.topics.clear();
    try {
      await ctx.data.upsertKnownTopic(m.chat, thread, name, closed);
    } catch (error) {
      logger.warn('tracker.topic_failed', { error });
    }
  }
}
