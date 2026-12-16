import { randomUUID } from 'node:crypto';
import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgMessage } from '../telegram/telegram-update.schemas.ts';
import { threadOf } from '../telegram/telegram-update.schemas.ts';
import { bold, code, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { replyTo } from '../updates/replies.service.ts';
import { fillTemplate } from '../templates/template.render.ts';
import { normalizeName } from '../proof/proof-submission.parser.ts';
import { formatMoney, matchTitle, parsePaymentMessage, type PaymentItem } from './payment-message.parser.ts';

/**
 * Оплаты слотов в закрытой группе: /payments привязывает группу (или тему) к организатору,
 * по желанию — к турниру и стадии. Дальше админ группы пишет оплаты строками или присылает
 * фото чека с подписью. Бот записывает их (чек — в приватное хранилище), отвечает сводкой,
 * а лист турнира в Google-таблице пересобирается сам.
 */
const FORMAT = [code('НАЗВАНИЕ ТУРНИРА'), code('СТАДИЯ'), code('HyperPower 500 @кто_платил'), code('Vortex Crush 1 000 ₽ @кто_платил # комментарий')].join('\n');

type CbMessage = { message_id: number; chat: { id: number; type: string }; message_thread_id?: number; is_topic_message?: boolean };

export async function handlePaymentsCommand(ctx: BotContext, m: TgMessage, args: string[], denied: string | null): Promise<void> {
  const thread = threadOf(m);
  if (denied) return replyTo(ctx, m, thread, denied);
  if (!m.from) return;
  if (args[0] === 'off' || args[0] === 'выкл') {
    await ctx.data.unbindPaymentChat(m.chat.id, thread);
    return replyTo(ctx, m, thread, 'Оплаты в этой теме больше не принимаются.');
  }
  const tournaments = await ctx.data.listTournaments(m.from.id, 'payments.manage');
  if (!tournaments.length) return replyTo(ctx, m, thread, 'Оплаты записывает только владелец турнира. Активных турниров нет.');
  const rows: Array<Array<{ text: string; callback_data: string }>> = tournaments.map((t) => [{ text: t.title.slice(0, 60), callback_data: `pm_t:${t.id}` }]);
  rows.push([{ text: '📝 Турнир и стадия — первыми строками', callback_data: 'pm_any' }]);
  await replyTo(ctx, m, thread, `${bold('Оплаты слотов в этой теме')}\nДля какого турнира? Можно не выбирать — тогда пишите турнир и стадию первыми строками.\n\nФормат:\n${FORMAT}`, rows);
}

async function finishBind(ctx: BotContext, cb: { id: string; from: { id: number } }, msg: CbMessage, tournamentId: string | null, stageId: string | null): Promise<void> {
  const userId = await ctx.data.linkedUserId(cb.from.id);
  if (!userId) return;
  const thread = msg.is_topic_message && msg.message_thread_id ? msg.message_thread_id : null;
  await ctx.data.bindPaymentChat(msg.chat.id, thread, userId, tournamentId, stageId);
  await ctx.data.audit({ actorUserId: userId, telegramId: cb.from.id, action: 'payments.chat_bound', objectType: 'tg_chat', tournamentId, after: { chat_id: msg.chat.id, thread_id: thread, stage_id: stageId } });
  const title = tournamentId ? await ctx.data.tournamentTitle(tournamentId) : null;
  const stage = stageId && tournamentId ? (await ctx.data.stagesOf(tournamentId)).find((s) => s.id === stageId)?.title : null;
  const where = title ? ` турнира ${bold(title)}${stage ? ` · ${bold(stage)}` : ' — стадия первой строкой'}` : ' — турнир и стадия первыми строками';
  await ctx.data.enqueue({
    kind: 'edit_text',
    payload: { chat_id: msg.chat.id, message_id: msg.message_id, text: `✅ Тема принимает оплаты слотов${where}.\n\n${FORMAT}\n\nФото чека с подписью тоже можно. Выключить: /payments off` },
    priority: 90,
    chatId: msg.chat.id,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: 0,
  });
}

export async function handlePaymentsCallback(ctx: BotContext, cb: { id: string; from: { id: number }; data?: string; message?: CbMessage }): Promise<boolean> {
  const data = cb.data ?? '';
  const t = /^pm_t:([0-9a-f-]{36})$/.exec(data);
  const s = /^pm_s:([0-9a-f-]{36}):([0-9a-f-]{36}|any)$/.exec(data);
  if ((!t && !s && data !== 'pm_any') || !cb.message) return false;
  const answer = (text?: string) => ctx.api.service('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text, show_alert: true } : {}) });
  if (!(await ctx.admins.isAdmin(cb.message.chat.id, cb.from.id))) {
    await answer('Только администраторы чата');
    return true;
  }
  const tournamentId = t ? (t[1] as string) : s ? (s[1] as string) : null;
  if (tournamentId && !(await ctx.data.access(cb.from.id, tournamentId, 'payments.manage')).ok) {
    await answer('Это не ваш турнир');
    return true;
  }
  await answer();
  if (t && tournamentId) {
    // Второй шаг: стадия (или «по строке»)
    const stages = await ctx.data.stagesOf(tournamentId);
    const rows = stages.map((st) => [{ text: st.title.slice(0, 60), callback_data: `pm_s:${tournamentId}:${st.id}` }]);
    rows.push([{ text: '📝 Стадия — первой строкой', callback_data: `pm_s:${tournamentId}:any` }]);
    await ctx.data.enqueue({
      kind: 'edit_text',
      payload: { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: 'За какую стадию оплаты в этой теме?', keyboard: rows },
      priority: 90,
      chatId: cb.message.chat.id,
      maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
      jitterMaxMs: 0,
    });
    return true;
  }
  const stageId = s && s[2] !== 'any' ? (s[2] as string) : null;
  if (stageId && tournamentId && !(await ctx.data.stagesOf(tournamentId)).some((x) => x.id === stageId)) return true;
  await finishBind(ctx, cb, cb.message, tournamentId, stageId);
  return true;
}

/** Сообщение в теме оплат. true — это была тема оплат (обработано). */
export async function handlePaymentMessage(ctx: BotContext, m: TgMessage): Promise<boolean> {
  const from = m.from;
  const text = m.text ?? m.caption;
  if (!from || !text) return false;
  const thread = threadOf(m);
  const chat = await ctx.data.paymentChat(m.chat.id, thread);
  if (!chat) return false;
  if (!(await ctx.admins.isAdmin(m.chat.id, from.id))) return true;
  const parsed = parsePaymentMessage(text);
  if (!parsed.items.length) {
    if (m.photo || /\d/.test(text)) await replyTo(ctx, m, thread, `Не нашёл оплат. Формат:\n${FORMAT}`);
    return true;
  }
  // Турнир и стадия: из привязки темы или из первых строк сообщения
  const headers = [...parsed.headers];
  let tournamentId = chat.tournamentId;
  if (!tournamentId || headers.length === 2) {
    const mine = await ctx.data.listTournaments(from.id, 'payments.manage');
    const hit = headers.length ? matchTitle(headers[0] as string, mine) : null;
    if (hit) {
      tournamentId = hit;
      headers.shift();
    }
  }
  if (!tournamentId) {
    await replyTo(ctx, m, thread, `Первой строкой — название турнира (как на сайте), второй — стадия.\n\n${FORMAT}`);
    return true;
  }
  const access = await ctx.data.access(from.id, tournamentId, 'payments.manage');
  if (!access.ok) {
    await replyTo(ctx, m, thread, 'Оплаты этого турнира записывает только его владелец.');
    return true;
  }
  const stages = await ctx.data.stagesOf(tournamentId);
  let stageId = chat.tournamentId === tournamentId ? chat.stageId : null;
  if (headers.length) stageId = matchTitle(headers[0] as string, stages) ?? stageId;
  if (!stageId) {
    await replyTo(ctx, m, thread, `За какую стадию? Добавьте строку со стадией: ${stages.map((s) => escapeHtml(s.title)).join(', ') || 'в турнире нет стадий'}.`);
    return true;
  }
  // Чек: самое большое фото → приватное хранилище
  let receiptPath: string | null = null;
  const photo = m.photo?.length ? (m.photo[m.photo.length - 1] as { file_id: string }) : null;
  if (photo) {
    const bytes = await ctx.api.downloadFile(photo.file_id);
    const path = `${tournamentId}/${randomUUID()}.jpg`;
    if (bytes && (await ctx.data.uploadReceipt(path, bytes, 'image/jpeg'))) receiptPath = path;
  }
  const rows = [];
  for (const it of parsed.items) {
    const match = await ctx.data.matchTeam(normalizeName(it.team));
    const teamId = match.match === 'matched' ? match.teamId : null;
    const slot = teamId ? await ctx.data.teamSlotInStage(stageId, teamId) : null;
    rows.push({
      tournament_id: tournamentId,
      stage_id: stageId,
      group_id: slot?.groupId ?? null,
      team_id: teamId,
      team_name: it.team,
      amount: it.amount,
      currency: it.currency,
      payer: it.payer ? `@${it.payer}` : null,
      note: it.note,
      source: 'telegram',
      source_chat_id: m.chat.id,
      source_message_id: m.message_id,
      receipt_file_id: photo?.file_id ?? null,
      receipt_path: receiptPath,
      created_by: access.user_id ?? null,
      created_by_telegram: from.id,
    });
  }
  const saved = await ctx.data.insertPayments(rows);
  await ctx.data.audit({ actorUserId: access.user_id ?? null, telegramId: from.id, action: 'payments.added', objectType: 'tournament', objectId: tournamentId, tournamentId, after: { count: saved, source: 'telegram', stage_id: stageId } });
  const title = (await ctx.data.tournamentTitle(tournamentId)) ?? 'турнир';
  const stageName = stages.find((s) => s.id === stageId)?.title ?? '';
  const template = access.user_id ? (await ctx.data.templatesFor(access.user_id)).payout : undefined;
  const lines = parsed.items.map((it) => paymentLine(it, title, stageName, template));
  const summary = [
    `💰 ${bold(title)} · ${escapeHtml(stageName)}: записано ${saved}${saved < parsed.items.length ? ` (повторов пропущено: ${parsed.items.length - saved})` : ''}${receiptPath ? ' · 📎 чек сохранён' : ''}`,
    '',
    ...lines,
    '',
    `Итого: ${totalByCurrency(parsed.items)}`,
    ...(parsed.errors.length ? ['', `Не понял: ${parsed.errors.map((e) => escapeHtml(e)).join(' · ')}`] : []),
  ].join('\n');
  await replyTo(ctx, m, thread, summary);
  return true;
}

function paymentLine(it: PaymentItem, tournament: string, stage: string, template: string | undefined): string {
  const values = {
    tournament: escapeHtml(tournament),
    stage: escapeHtml(stage),
    slot: it.slot ? String(it.slot) : '',
    team: escapeHtml(it.team),
    amount: escapeHtml(formatMoney(it.amount, it.currency)),
    payer: it.payer ? `@${escapeHtml(it.payer)}` : '',
    date: new Date().toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' }),
  };
  if (template) return fillTemplate('payout', template, values);
  return `${values.team} — ${bold(formatMoney(it.amount, it.currency))}${it.payer ? ` · ${values.payer}` : ''}${it.note ? ` <i>${escapeHtml(it.note)}</i>` : ''}`;
}

export function totalByCurrency(items: readonly PaymentItem[]): string {
  const sums = new Map<string, number>();
  for (const it of items) sums.set(it.currency, Math.round(((sums.get(it.currency) ?? 0) + it.amount) * 100) / 100);
  return [...sums.entries()].map(([c, v]) => escapeHtml(formatMoney(v, c as PaymentItem['currency']))).join(' + ');
}
