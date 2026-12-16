import type { TelegramApi } from '../telegram/telegram-api.client.ts';
import type { TelegramFailure } from '../telegram/telegram-errors.policy.ts';
import type { Binding, BotData } from '../data/bot-data.service.ts';
import type { Operation } from './retry.policy.ts';
import type { ParsedJob } from './outbox-job.schemas.ts';
import { renderTeamlist } from '../render/teamlist.renderer.ts';
import { regWelcomeMessage } from '../registration/reg-welcome.renderer.ts';
import { renderLobby } from '../render/lobby.renderer.ts';
import { dailyText, rewardText } from '../render/advent.renderer.ts';
import { inviteKeyboard, inviteText } from '../registration/registration.renderer.ts';

/**
 * Выполнение одной задачи очереди. Текст постов собирается здесь, по актуальным данным БД
 * (6.13 д). Возвращает итог, решение о повторе принимает воркер.
 */
export type HandlerResult =
  | { type: 'sent'; messageId: number | null; note?: string; where?: { chatId: number; threadId: number | null } }
  | { type: 'failed'; failure: TelegramFailure; operation: Operation; bindingId: string | null }
  | { type: 'skip'; outcome: 'skipped_no_binding' | 'cancelled'; reason: string; bindingId?: string };

type Keyboard = Array<Array<{ text: string; callback_data: string } | { text: string; url: string }>> | undefined;

function markup(keyboard: Keyboard): Record<string, unknown> {
  return keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {};
}

function target(chatId: number, threadId: number | null | undefined): Record<string, unknown> {
  return threadId ? { chat_id: chatId, message_thread_id: threadId } : { chat_id: chatId };
}

export type HandlerDeps = { api: TelegramApi; data: BotData; miniAppUrl?: (qid: string) => string | null; siteUrl?: string | null };

/** Публикация «на месте»: правим уже отправленное сообщение; если его удалили — шлём новое. */
async function publishInPlace(
  deps: HandlerDeps,
  kind: 'teamlist' | 'lobby',
  objectId: string,
  binding: Binding,
  html: string,
): Promise<HandlerResult> {
  const existing = await deps.data.published(kind, objectId, binding.chat_id, binding.thread_id);
  if (existing) {
    const edit = await deps.api.call<unknown>('editMessageText', {
      chat_id: binding.chat_id,
      message_id: existing.message_id,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
    if (edit.ok) {
      await deps.data.touchPublished(existing.id);
      return { type: 'sent', messageId: existing.message_id, note: 'edited', where: { chatId: binding.chat_id, threadId: binding.thread_id } };
    }
    if (edit.failure.kind === 'not_modified') return { type: 'sent', messageId: existing.message_id, note: 'not_modified' };
    if (edit.failure.kind !== 'edit_target_missing') return { type: 'failed', failure: edit.failure, operation: 'edit', bindingId: binding.id };
  }
  const sent = await deps.api.call<{ message_id: number }>('sendMessage', {
    ...target(binding.chat_id, binding.thread_id),
    text: html,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
  if (!sent.ok) return { type: 'failed', failure: sent.failure, operation: 'send', bindingId: binding.id };
  await deps.data.savePublished({ kind, objectId, binding, messageId: sent.result.message_id, replaceId: existing?.id ?? null });
  return { type: 'sent', messageId: sent.result.message_id, note: existing ? 'republished' : 'published', where: { chatId: binding.chat_id, threadId: binding.thread_id } };
}

async function deletePublished(deps: HandlerDeps, kind: 'teamlist' | 'lobby', objectId: string, binding: Binding): Promise<HandlerResult> {
  const existing = await deps.data.published(kind, objectId, binding.chat_id, binding.thread_id);
  if (!existing) return { type: 'sent', messageId: null, note: 'nothing_to_delete' };
  const res = await deps.api.call<boolean>('deleteMessage', { chat_id: binding.chat_id, message_id: existing.message_id });
  if (!res.ok && res.failure.kind !== 'delete_target_missing') return { type: 'failed', failure: res.failure, operation: 'delete', bindingId: binding.id };
  await deps.data.markPublishedDeleted(existing.id);
  return { type: 'sent', messageId: existing.message_id, note: 'deleted' };
}

async function activeBinding(deps: HandlerDeps, id: string): Promise<Binding | HandlerResult> {
  const binding = await deps.data.getBinding(id);
  if (!binding) return { type: 'skip', outcome: 'skipped_no_binding', reason: 'привязка удалена' };
  if (!binding.is_active) return { type: 'skip', outcome: 'skipped_no_binding', reason: 'привязка неактивна', bindingId: binding.id };
  return binding;
}

function isResult(v: Binding | HandlerResult): v is HandlerResult {
  return 'type' in v;
}

export async function executeJob(job: ParsedJob, deps: HandlerDeps): Promise<HandlerResult> {
  switch (job.kind) {
    case 'send_text': {
      const p = job.payload;
      const res = await deps.api.call<{ message_id: number }>('sendMessage', {
        ...target(p.chat_id, p.thread_id),
        text: p.text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...(p.reply_to_message_id ? { reply_parameters: { message_id: p.reply_to_message_id, allow_sending_without_reply: true } } : {}),
        ...markup(p.keyboard),
      });
      return res.ok
        ? { type: 'sent', messageId: res.result.message_id, where: { chatId: p.chat_id, threadId: p.thread_id ?? null } }
        : { type: 'failed', failure: res.failure, operation: 'send', bindingId: null };
    }
    case 'edit_text': {
      const p = job.payload;
      const res = await deps.api.call<unknown>('editMessageText', {
        chat_id: p.chat_id,
        message_id: p.message_id,
        text: p.text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...markup(p.keyboard),
      });
      if (res.ok || res.failure.kind === 'not_modified') return { type: 'sent', messageId: p.message_id };
      if (res.failure.kind === 'edit_target_missing') return { type: 'skip', outcome: 'cancelled', reason: 'сообщение удалено' };
      return { type: 'failed', failure: res.failure, operation: 'edit', bindingId: null };
    }
    case 'delete_message': {
      const res = await deps.api.call<boolean>('deleteMessage', { chat_id: job.payload.chat_id, message_id: job.payload.message_id });
      if (res.ok || res.failure.kind === 'delete_target_missing' || res.failure.kind === 'bad_request') return { type: 'sent', messageId: null };
      return { type: 'failed', failure: res.failure, operation: 'delete', bindingId: null };
    }
    case 'teamlist_publish': {
      const binding = await activeBinding(deps, job.payload.binding_id);
      if (isResult(binding)) return binding;
      const data = await deps.data.teamlistData(job.payload.group_id);
      if (!data) return { type: 'skip', outcome: 'cancelled', reason: 'группа удалена' };
      return publishInPlace(deps, 'teamlist', job.payload.group_id, binding, renderTeamlist({ ...data, updatedAt: new Date() }));
    }
    case 'teamlist_delete': {
      const binding = await activeBinding(deps, job.payload.binding_id);
      if (isResult(binding)) return binding;
      return deletePublished(deps, 'teamlist', job.payload.group_id, binding);
    }
    case 'lobby_publish': {
      const binding = await activeBinding(deps, job.payload.binding_id);
      if (isResult(binding)) return binding;
      const lobby = await deps.data.lobbyData(job.payload.match_id);
      if (!lobby) return { type: 'skip', outcome: 'cancelled', reason: 'нет данных лобби' };
      const result = await publishInPlace(deps, 'lobby', job.payload.match_id, binding, renderLobby(lobby));
      if (result.type === 'sent') await deps.data.markLobbyPublished(job.payload.match_id);
      return result;
    }
    case 'lobby_delete': {
      const binding = await activeBinding(deps, job.payload.binding_id);
      if (isResult(binding)) return binding;
      return deletePublished(deps, 'lobby', job.payload.match_id, binding);
    }
    case 'advent_reward': {
      const reward = await deps.data.adventReward(job.payload.open_id, job.payload.chat_id);
      if (!reward) return { type: 'skip', outcome: 'cancelled', reason: 'открытие не найдено' };
      const res = await deps.api.call<{ message_id: number }>('sendMessage', { chat_id: job.payload.chat_id, text: rewardText(reward), parse_mode: 'HTML' });
      return res.ok ? { type: 'sent', messageId: res.result.message_id } : { type: 'failed', failure: res.failure, operation: 'send', bindingId: null };
    }
    case 'stage_invite': {
      const view = await deps.data.inviteView(job.payload.qualification_id, deps.miniAppUrl ?? (() => null), deps.siteUrl ?? null);
      if (!view || (view.status !== 'admitted' && view.status !== 'registered')) return { type: 'skip', outcome: 'cancelled', reason: 'приглашение неактуально' };
      const res = await deps.api.call<{ message_id: number }>('sendMessage', {
        chat_id: job.payload.chat_id,
        text: inviteText(view),
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: inviteKeyboard(view) },
      });
      return res.ok ? { type: 'sent', messageId: res.result.message_id } : { type: 'failed', failure: res.failure, operation: 'send', bindingId: null };
    }
    case 'reg_welcome': {
      const data = await deps.data.regWelcomeData(job.payload.slot_id);
      if (!data) return { type: 'skip', outcome: 'cancelled', reason: 'команда уже не в слоте' };
      const pref = await deps.data.deliveryPref(job.payload.chat_id);
      const msg = regWelcomeMessage(data, pref, deps.siteUrl ?? null);
      const res = await deps.api.call<{ message_id: number }>('sendMessage', {
        chat_id: job.payload.chat_id,
        text: msg.text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: msg.keyboard },
      });
      return res.ok ? { type: 'sent', messageId: res.result.message_id } : { type: 'failed', failure: res.failure, operation: 'send', bindingId: null };
    }
    case 'lobby_dm': {
      const lobby = await deps.data.lobbyData(job.payload.match_id);
      if (!lobby) return { type: 'skip', outcome: 'cancelled', reason: 'нет данных лобби' };
      const res = await deps.api.call<{ message_id: number }>('sendMessage', { chat_id: job.payload.chat_id, text: renderLobby(lobby), parse_mode: 'HTML' });
      return res.ok ? { type: 'sent', messageId: res.result.message_id } : { type: 'failed', failure: res.failure, operation: 'send', bindingId: null };
    }
    case 'send_photo': {
      const p = job.payload;
      const url = await deps.data.renderUrl(p.storage_path);
      if (!url) return { type: 'skip', outcome: 'cancelled', reason: 'картинка не найдена в хранилище' };
      const res = await deps.api.call<{ message_id: number }>('sendPhoto', { ...target(p.chat_id, p.thread_id), photo: url, ...(p.caption ? { caption: p.caption, parse_mode: 'HTML' } : {}) }, 30_000);
      if (!res.ok) return { type: 'failed', failure: res.failure, operation: 'send', bindingId: null };
      // Файл больше не нужен: Telegram хранит фото у себя
      await deps.data.removeRender(p.storage_path);
      return { type: 'sent', messageId: res.result.message_id, where: { chatId: p.chat_id, threadId: p.thread_id ?? null } };
    }
    case 'advent_daily': {
      const day = job.payload.day;
      const res = await deps.api.call<{ message_id: number }>('sendMessage', {
        chat_id: job.payload.chat_id,
        text: dailyText(day, null),
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: `🎁 Открыть день ${day}`, callback_data: `adv:o:${day}` }], [{ text: '📅 Календарь', callback_data: 'adv:g' }]] },
      });
      return res.ok ? { type: 'sent', messageId: res.result.message_id } : { type: 'failed', failure: res.failure, operation: 'send', bindingId: null };
    }
  }
}
