import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgMessage } from '../telegram/telegram-update.schemas.ts';
import { threadOf } from '../telegram/telegram-update.schemas.ts';
import { bold, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { replyTo } from '../updates/replies.service.ts';
import type { SlotCommand } from './slot-command.parser.ts';
import { teamIdentity } from './team-names.helpers.ts';

/**
 * «-4», «4 Название | ТЕГ | @кеп», «+v 4», «-v 4» в теме, привязанной к тимлисту группы.
 * Работает только у админа чата с привязанным аккаунтом и правом «Слоты» в турнире.
 * Остальным бот молчит — это обычный текст. После правки тимлист в теме обновляется сам.
 */
const ERRORS: Record<string, string> = {
  slot_taken: 'слот занят',
  slot_empty: 'слот пустой',
  team_already_in_stage: 'команда уже стоит в этой стадии',
  slot_out_of_range: 'такого номера слота нет',
  group_not_found: 'группа не найдена',
  invalid_input: 'не понял название или тег',
};

/** true — сообщение было командой слота в теме тимлиста (обработано). */
export async function handleSlotCommand(ctx: BotContext, m: TgMessage, cmd: SlotCommand): Promise<boolean> {
  const from = m.from;
  if (!from) return false;
  const thread = threadOf(m);
  const binding = (await ctx.data.bindingsForThread(m.chat.id, thread)).find((b) => b.purpose === 'teamlist' && b.group_id);
  if (!binding?.group_id) return false;
  if (!(await ctx.admins.isAdmin(m.chat.id, from.id))) return false;
  const access = await ctx.data.access(from.id, binding.tournament_id, 'slots.edit');
  if (!access.ok) {
    await replyTo(ctx, m, thread, access.error === 'not_linked' ? 'Сначала привяжите аккаунт: «Профиль» на сайте → /link КОД мне в личку.' : 'Нет права менять слоты в этом турнире.');
    return true;
  }
  const groupId = binding.group_id;
  const env = { maxAttempts: ctx.env.BOT_MAX_ATTEMPTS, jitterMaxMs: 0 };
  let text: string;
  let after: Record<string, unknown>;

  if (cmd.kind === 'release') {
    const r = await ctx.data.releaseSlotNumber(groupId, cmd.slot);
    if (!r.ok) return reply(ctx, m, thread, `Слот ${cmd.slot}: ${ERRORS[r.error ?? ''] ?? 'не получилось'}`);
    text = `➖ Слот ${cmd.slot} освобождён: ${bold(r.team_name ?? 'команда')}`;
    after = { slot: cmd.slot, team_id: r.team_id ?? null };
  } else if (cmd.kind === 'vip') {
    const r = await ctx.data.setSlotVip(groupId, cmd.slot, cmd.on);
    if (!r.ok) return reply(ctx, m, thread, `Слот ${cmd.slot}: ${ERRORS[r.error ?? ''] ?? 'не получилось'}`);
    text = cmd.on ? `⭐ ${bold(r.team_name ?? 'Команда')} — VIP` : `VIP снят: ${bold(r.team_name ?? 'команда')}`;
    after = { slot: cmd.slot, vip: cmd.on };
  } else {
    const ident = teamIdentity(cmd.name, cmd.tag);
    const captainId = cmd.captain && from.username && cmd.captain.toLowerCase() === from.username.toLowerCase() ? from.id : null;
    const team = await ctx.data.teamUpsert({ ...ident, captainUsername: cmd.captain, captainId });
    if (!team.ok || !team.team_id) return reply(ctx, m, thread, `Не получилось: ${ERRORS[team.error ?? ''] ?? 'ошибка'}`);
    const r = await ctx.data.claimSlotAt(groupId, team.team_id, cmd.slot, access.user_id ?? null);
    if (!r.ok) {
      if (r.error === 'slot_taken') {
        const who = await ctx.data.slotOccupant(groupId, cmd.slot);
        return reply(ctx, m, thread, `Слот ${cmd.slot} занят${who ? `: ${bold(who)}` : ''}. Сначала «-${cmd.slot}».`);
      }
      if (r.error === 'team_already_in_stage') return reply(ctx, m, thread, `${bold(ident.name)} уже стоит в группе ${escapeHtml(r.group_name ?? 'этой стадии')}.`);
      return reply(ctx, m, thread, `Слот ${cmd.slot}: ${ERRORS[r.error ?? ''] ?? 'не получилось'}`);
    }
    text = `➕ ${bold(ident.name)} → слот ${cmd.slot}${team.created ? ' (новая команда)' : ''}${r.overflow ? ' ⚠️ перевес' : ''}`;
    after = { slot: cmd.slot, team_id: team.team_id, created: team.created ?? false };
  }

  await ctx.data.audit({
    actorUserId: access.user_id ?? null,
    telegramId: from.id,
    action: `slot.bot_${cmd.kind}`,
    objectType: 'group',
    objectId: groupId,
    tournamentId: binding.tournament_id,
    after,
  });
  await ctx.data.refreshTeamlist(groupId, binding.tournament_id, env);
  await replyTo(ctx, m, thread, text);
  return true;
}

async function reply(ctx: BotContext, m: TgMessage, thread: number | null, html: string): Promise<boolean> {
  await replyTo(ctx, m, thread, html);
  return true;
}
