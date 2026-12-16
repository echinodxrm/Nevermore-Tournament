import type { BotContext } from './bot-context.types.ts';
import { threadOf, tgUpdateSchema, type TgUpdate } from '../telegram/telegram-update.schemas.ts';
import { parseCommand } from '../commands/command.parser.ts';
import { handleCommand } from '../commands/command.handlers.ts';
import { handleCallback } from '../commands/callback.handlers.ts';
import { handleProofMessage } from '../proof/proof.handlers.ts';
import { parseSlotCommand } from '../chat/slot-command.parser.ts';
import { handleSlotCommand } from '../chat/slot-command.handlers.ts';
import { handleTemplateSample } from '../templates/template.handlers.ts';
import { handlePaymentMessage } from '../payments/payment.handlers.ts';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * Разбор входящих обновлений. Бот отвечает только на команды; обычные сообщения в группах
 * игнорируются (SEC-27). Флуд-контроль — до любых обращений к БД.
 */
export async function routeUpdate(ctx: BotContext, raw: unknown): Promise<void> {
  const parsed = tgUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    logger.debug('update.ignored_shape');
    return;
  }
  const update: TgUpdate = parsed.data;
  try {
    if (update.message) {
      const m = update.message;
      if (m.migrate_to_chat_id) {
        await ctx.data.migrateChat(m.chat.id, m.migrate_to_chat_id);
        logger.info('chat.migrated');
        return;
      }
      // Журнал сообщений (для /clear) и названия тем — по всем сообщениям групп
      await ctx.tracker.seeMessage(ctx, m);
      if (!m.from || m.from.is_bot) return;
      const isGroup = m.chat.type === 'group' || m.chat.type === 'supergroup';
      if (isGroup) {
        // Запоминаем ID пишущих в чатах турнира — тогда игрокам не нужно нажимать «Старт»
        await ctx.tracker.seeUser(ctx, m.from);
        for (const e of m.entities ?? []) if (e.type === 'text_mention' && e.user) await ctx.tracker.seeUser(ctx, e.user);
      }
      const cmd = parseCommand(m.text, ctx.env.TELEGRAM_BOT_USERNAME);
      if (!cmd) {
        if (m.chat.type === 'private') {
          if (ctx.flood.check(m.from.id, m.chat.id, Date.now()) !== 'allow') return;
          await handleTemplateSample(ctx, m);
          return;
        }
        // Не команда: быстрые команды слотов в теме тимлиста или заявка /proof; остальное игнорируется (SEC-27)
        // Тема оплат слотов: строки оплат и фото чеков с подписью
        if (isGroup && (m.text || m.caption) && (await ctx.data.paymentChat(m.chat.id, threadOf(m)))) {
          if (ctx.flood.check(m.from.id, m.chat.id, Date.now()) !== 'allow') return;
          await handlePaymentMessage(ctx, m);
          return;
        }
        if (isGroup && m.text) {
          const slotCmd = parseSlotCommand(m.text);
          if (slotCmd) {
            if (ctx.flood.check(m.from.id, m.chat.id, Date.now()) !== 'allow') return;
            if (await handleSlotCommand(ctx, m, slotCmd)) return;
          }
          if (m.text.includes('@')) {
            if (ctx.flood.check(m.from.id, m.chat.id, Date.now()) !== 'allow') return;
            await handleProofMessage(ctx, m);
          }
        }
        return;
      }
      const verdict = ctx.flood.check(m.from.id, m.chat.id, Date.now());
      if (verdict !== 'allow') {
        if (verdict === 'blocked') logger.warn('flood.blocked', { chat_type: m.chat.type });
        return;
      }
      await ctx.data.touchTgUser(m.from, false);
      await handleCommand(ctx, m, cmd);
      return;
    }
    if (update.callback_query) {
      const cb = update.callback_query;
      if (cb.from.is_bot) return;
      if (ctx.flood.check(cb.from.id, cb.message?.chat.id ?? cb.from.id, Date.now()) !== 'allow') return;
      await handleCallback(ctx, cb);
      return;
    }
    if (update.my_chat_member) {
      const u = update.my_chat_member;
      const status = u.new_chat_member.status;
      if (u.chat.type !== 'private') {
        const known = status === 'administrator' || status === 'creator' ? 'administrator' : status === 'left' || status === 'kicked' ? 'left' : 'member';
        await ctx.data.upsertKnownChat(u.chat, known);
      }
      if (status === 'left' || status === 'kicked') {
        await ctx.data.deactivateChat(u.chat.id, 'бота удалили из чата');
        logger.info('chat.bot_removed', { chat_type: u.chat.type });
      }
      return;
    }
    if (update.chat_member) {
      // Кто-то подписался на канал или вступил в чат, где бот администратор
      const u = update.chat_member;
      const status = u.new_chat_member.status;
      if (u.chat.type === 'channel') await ctx.membership.markMember(u.chat.id, u.new_chat_member.user.id, status);
      if (['member', 'administrator', 'creator', 'restricted'].includes(status)) await ctx.tracker.seeUser(ctx, u.new_chat_member.user);
    }
  } catch (error) {
    logger.error('update.failed', { update_id: update.update_id, error });
  }
}
