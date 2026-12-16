import type { BotContext } from '../updates/bot-context.types.ts';
import type { TelegramApi } from '../telegram/telegram-api.client.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { GROUP_ADMIN_COMMANDS, ORGANIZER_PRIVATE_COMMANDS, PLAYER_PRIVATE_COMMANDS } from '../render/home.renderer.ts';

/**
 * Меню команд Telegram по ролям:
 *  • личка — меню игрока; у организатора (привязан к панели) — своё меню для его чата;
 *  • группы — команды управления видят только администраторы, участники — пустое меню.
 * Меню — только подсказка: каждая команда организатора всё равно проверяет привязку и права.
 */
export async function installDefaultMenus(api: TelegramApi): Promise<void> {
  const calls: Array<[string, Record<string, unknown>]> = [
    // Старое меню «для всех» из прошлых версий убираем, иначе оно всплывает в группах у всех участников
    ['deleteMyCommands', { scope: { type: 'default' } }],
    ['deleteMyCommands', { scope: { type: 'all_group_chats' } }],
    ['setMyCommands', { commands: PLAYER_PRIVATE_COMMANDS, scope: { type: 'all_private_chats' } }],
    ['setMyCommands', { commands: GROUP_ADMIN_COMMANDS, scope: { type: 'all_chat_administrators' } }],
  ];
  for (const [method, params] of calls) {
    const res = await api.service(method, params);
    if (!res.ok) logger.warn('menu.install_failed', { method, scope: (params.scope as { type: string }).type, failure: res.failure.kind });
  }
}

/** Меню лички конкретного человека: организаторское после /link, обычное после /unlink. */
export async function syncPersonalMenu(ctx: BotContext, telegramUserId: number, organizer: boolean): Promise<void> {
  const scope = { type: 'chat', chat_id: telegramUserId };
  const res = organizer
    ? await ctx.api.service('setMyCommands', { commands: ORGANIZER_PRIVATE_COMMANDS, scope })
    : await ctx.api.service('deleteMyCommands', { scope });
  if (!res.ok) logger.warn('menu.personal_failed', { organizer, failure: res.failure.kind });
}
