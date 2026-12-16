import type { BotContext } from '../updates/bot-context.types.ts';
import type { ProofSettings } from '../data/bot-data.service.ts';
import { bold, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { fillTemplate } from '../templates/template.render.ts';
import { mskDayTime } from '../render/time.helpers.ts';
import { teamIdentity } from '../chat/team-names.helpers.ts';
import { deriveTag } from '../proof/proof-submission.parser.ts';
import { REPLY_PRIORITY } from '../updates/replies.service.ts';
import { startBotHint } from './reg-welcome.renderer.ts';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * Авторегистрация: тема пруфов привязана к группе (/autoreg). Заявка засчитана → команда
 * (найдена в библиотеке или создана) встаёт в первый свободный слот с auto_slot_from до
 * вместимости, тимлист обновляется, в тему уходит короткое подтверждение, капитану — в личку.
 */
export type AutoregInput = {
  settings: ProofSettings;
  teamName: string;
  tag: string | null;
  captain: string | null;
  sender: { id: number; username?: string };
  replyTo: { chatId: number; threadId: number | null; messageId: number | null };
};

const ERRORS: Record<string, string> = {
  group_full: 'мест в группе нет — команда в резерве, решит организатор',
  group_closed: 'группа уже играет — регистрация закрыта',
  group_not_found: 'группа не найдена — организатору: /autoreg заново',
};

export async function autoregister(ctx: BotContext, input: AutoregInput): Promise<void> {
  const groupId = input.settings.autoregGroupId;
  if (!groupId) return;
  try {
    const group = await ctx.data.groupInfo(groupId);
    if (!group || group.tournament_id !== input.settings.tournamentId) return;
    const captain = input.captain ?? input.sender.username ?? null;
    let captainId: number | null = null;
    if (captain && input.sender.username && captain.toLowerCase() === input.sender.username.toLowerCase()) captainId = input.sender.id;
    else if (captain) captainId = (await ctx.data.idsByUsernames([captain])).get(captain.toLowerCase()) ?? null;
    const ident = teamIdentity(input.teamName, input.tag ?? deriveTag(input.teamName));
    const team = await ctx.data.teamUpsert({ ...ident, captainUsername: captain, captainId: captain ? captainId : input.sender.id });
    if (!team.ok || !team.team_id) {
      logger.warn('autoreg.team_failed', { error: team.error });
      return;
    }
    const slot = await ctx.data.autoregSlot(groupId, team.team_id);
    const target = { chat_id: input.replyTo.chatId, thread_id: input.replyTo.threadId, ...(input.replyTo.messageId ? { reply_to_message_id: input.replyTo.messageId } : {}) };
    if (!slot.ok) {
      await enqueueText(ctx, input, target, `📝 ${bold(ident.name)}: ${ERRORS[slot.error ?? ''] ?? 'не удалось вписать'}`);
      return;
    }
    if (!slot.existing) {
      await ctx.data.audit({
        actorUserId: null,
        telegramId: input.sender.id,
        action: 'slot.autoreg',
        objectType: 'group',
        objectId: groupId,
        tournamentId: group.tournament_id,
        after: { team_id: team.team_id, slot: slot.slot_number, created: team.created ?? false },
      });
      await ctx.data.refreshTeamlist(groupId, group.tournament_id, { maxAttempts: ctx.env.BOT_MAX_ATTEMPTS, jitterMaxMs: 0 });
    }
    const values = {
      team: escapeHtml(ident.name),
      tag: escapeHtml(ident.tag),
      captain: captain ? `@${escapeHtml(captain)}` : '',
      slot: String(slot.slot_number ?? ''),
      group: escapeHtml(slot.group_name ?? group.name),
      stage: escapeHtml(group.stageName),
      tournament: escapeHtml(group.tournamentTitle),
      time: escapeHtml(mskDayTime(group.starts_at)),
    };
    const custom = group.ownerId ? (await ctx.data.templatesFor(group.ownerId)).register : undefined;
    const text = custom
      ? fillTemplate('register', custom, values)
      : slot.existing
        ? `📝 ${bold(ident.name)} уже в группе ${values.group}, слот ${values.slot}`
        : `📝 ${bold(ident.name)} зарегистрирована: ${values.group}, слот ${values.slot} · ${values.time}`;
    // Капитану в личку пишет очередь (задача reg_welcome ставится триггером БД при занятии слота).
    // Если капитан ещё не запускал бота — подсказываем здесь: после /start сообщение дойдёт само.
    const needsStart = !slot.existing && (captainId === null ? Boolean(captain) : !(await ctx.data.startedBot(captainId)));
    await enqueueText(ctx, input, target, needsStart ? text + startBotHint(ctx.env.TELEGRAM_BOT_USERNAME, captain ?? null) : text);
  } catch (error) {
    logger.error('autoreg.failed', { error });
  }
}

async function enqueueText(ctx: BotContext, input: AutoregInput, payload: Record<string, unknown>, text: string): Promise<void> {
  await ctx.data.enqueue({
    kind: 'send_text',
    payload: { ...payload, text },
    priority: REPLY_PRIORITY,
    chatId: input.replyTo.chatId,
    tournamentId: input.settings.tournamentId,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: 0,
  });
}
