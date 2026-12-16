import type { BotContext } from '../updates/bot-context.types.ts';
import type { ProofSettings, RosterForRecheck } from '../data/bot-data.service.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { TokenBucket } from '../queue/rate-limiter.policy.ts';
import { REPLY_PRIORITY } from '../updates/replies.service.ts';
import { normalizeName, type ProofPlayer, teamKey } from './proof-submission.parser.ts';
import { renderProofReport, type ProofRow } from './proof-report.renderer.ts';
import { autoregister } from '../registration/autoreg.service.ts';

/**
 * /proof: определение ID игроков, проверка подписок «игрок × канал» (getChatMember, кэш 60 с),
 * оценка заявки в базе (evaluate_proof_submission) и отчёт реплаем.
 */
const PROOF_TTL_MS = 60_000;
// Защита от флуда заявками: на пользователя — 4 заявки, затем одна в 2 минуты
const attemptLimiter = new Map<number, TokenBucket>();

export function proofAttemptAllowed(userId: number, now: number): boolean {
  let bucket = attemptLimiter.get(userId);
  if (!bucket) {
    bucket = new TokenBucket(1 / 120, 4, now);
    attemptLimiter.set(userId, bucket);
    if (attemptLimiter.size > 5000) attemptLimiter.clear();
  }
  return bucket.tryTake(now) === 0;
}

type Resolved = ProofPlayer & { telegramUserId: number | null };

async function resolveIds(ctx: BotContext, players: ProofPlayer[], sender: { id: number; username?: string }): Promise<Resolved[]> {
  const unknown = players.filter((p) => p.telegramUserId === null && p.username).map((p) => p.username as string);
  const found = await ctx.data.idsByUsernames(unknown);
  return players.map((p) => {
    if (p.telegramUserId !== null) return p;
    const u = (p.username ?? '').toLowerCase();
    // Отправитель заявки — это капитан: его ID известен из самого сообщения
    if (sender.username && sender.username.toLowerCase() === u) return { ...p, telegramUserId: sender.id };
    return { ...p, telegramUserId: found.get(u) ?? null };
  });
}

async function checkPlayers(ctx: BotContext, players: Resolved[], settings: ProofSettings) {
  const checks = [];
  for (const p of players) {
    const missing: string[] = [];
    let failed = false;
    if (p.telegramUserId !== null) {
      for (const ch of settings.channels) {
        const r = await ctx.membership.check(ch.chat_id, p.telegramUserId, PROOF_TTL_MS, { recheckNegative: true });
        if (r.error) failed = true;
        else if (!r.member) missing.push(ch.title);
      }
    }
    checks.push({ username: p.username, label: p.label, telegram_user_id: p.telegramUserId, missing, failed: failed && missing.length === 0 });
  }
  return checks;
}

export type ProofRun = {
  settings: ProofSettings;
  kind: 'submit' | 'recheck';
  teamName: string;
  /** Из строки «Название | ТЕГ | @кеп» — для авторегистрации */
  tag?: string | null;
  captain?: string | null;
  teamKeyOverride?: string;
  teamIdOverride?: string | null;
  teamMatchOverride?: string;
  players: ProofPlayer[];
  sender: { id: number; username?: string };
  replyTo: { chatId: number; threadId: number | null; messageId: number | null };
};

/** Полный цикл: ID → подписки → оценка в базе → отчёт. Возвращает итог для вызывающего. */
export async function runProof(ctx: BotContext, run: ProofRun): Promise<{ status: string; report: string } | null> {
  const resolved = await resolveIds(ctx, run.players, run.sender);
  const checks = await checkPlayers(ctx, resolved, run.settings);
  let teamId = run.teamIdOverride ?? null;
  let match = run.teamMatchOverride ?? 'none';
  if (run.teamIdOverride === undefined) {
    const m = await ctx.data.matchTeam(normalizeName(run.teamName));
    teamId = m.teamId;
    match = m.match;
  }
  const key = run.teamKeyOverride ?? teamKey(teamId, run.teamName);
  const evaluation = await ctx.data.evaluateProof({
    tournamentId: run.settings.tournamentId,
    bindingId: run.settings.bindingId,
    kind: run.kind,
    chatId: run.replyTo.chatId,
    threadId: run.replyTo.threadId,
    messageId: run.replyTo.messageId,
    submittedBy: run.sender.id,
    teamName: run.teamName,
    teamKey: key,
    teamId,
    teamMatch: match,
    checks,
    min: run.settings.min,
  });
  if (!evaluation.ok || !evaluation.attempt_id || !evaluation.players) {
    logger.warn('proof.evaluate_rejected', { error: evaluation.error });
    return null;
  }
  if (run.kind === 'submit') await ctx.data.setAttemptHeader(evaluation.attempt_id, run.tag ?? null, run.captain ?? null);
  const rows: ProofRow[] = evaluation.players.map((p, i) => ({ label: checks[i]?.label ?? (p.username ? `@${p.username}` : 'игрок'), status: p.status, missing: p.missing }));
  const report = renderProofReport({
    teamName: run.teamName,
    teamMatch: match as 'matched' | 'ambiguous' | 'none',
    rows,
    valid: evaluation.valid ?? 0,
    total: evaluation.total ?? rows.length,
    min: run.settings.min,
    status: evaluation.status ?? 'rejected',
    kind: run.kind,
    botUsername: ctx.env.TELEGRAM_BOT_USERNAME,
  });
  await ctx.data.setProofReport(evaluation.attempt_id, report);
  // Антиспам: повторная заявка той же команды заменяет прошлый отчёт, а не добавляет новый
  const threadKey = `${run.replyTo.chatId}:${run.replyTo.threadId ?? 0}`;
  if (run.kind === 'submit') {
    const prevJob = ctx.antispam.previousReport(threadKey, key, Date.now());
    if (prevJob !== null && !(await ctx.data.cancelPendingJob(prevJob))) {
      const prevMessage = await ctx.data.outboxMessageId(prevJob);
      if (prevMessage) {
        await ctx.data.enqueue({
          kind: 'delete_message',
          payload: { chat_id: run.replyTo.chatId, message_id: prevMessage },
          priority: 40,
          chatId: run.replyTo.chatId,
          maxAttempts: 3,
          jitterMaxMs: 0,
        });
      }
    }
  }
  const jobId = await ctx.data.enqueue({
    kind: 'send_text',
    payload: {
      chat_id: run.replyTo.chatId,
      thread_id: run.replyTo.threadId,
      text: report,
      ...(run.replyTo.messageId ? { reply_to_message_id: run.replyTo.messageId } : {}),
    },
    priority: 50,
    chatId: run.replyTo.chatId,
    tournamentId: run.settings.tournamentId,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: 0,
  });
  if (run.kind === 'submit') ctx.antispam.rememberReport(threadKey, key, jobId, Date.now());
  const status = evaluation.status ?? 'rejected';
  if (run.kind === 'submit' && status === 'accepted' && run.settings.autoregGroupId) {
    await autoregister(ctx, {
      settings: run.settings,
      teamName: run.teamName,
      tag: run.tag ?? null,
      captain: run.captain ?? null,
      sender: run.sender,
      replyTo: run.replyTo,
    });
  }
  return { status, report };
}

/** Человек нажал «Старт»: досчитываем ожидающие заявки, где он был ⏳. */
export async function resumePendingProofs(ctx: BotContext, username: string | undefined): Promise<number> {
  if (!username) return 0;
  const ids = await ctx.data.pendingProofsFor(username);
  let n = 0;
  for (const id of ids) {
    const a = await ctx.data.proofAttempt(id);
    if (!a?.binding_id || !a.chat_id) continue;
    const settings = await ctx.data.proofSettingsForBinding(a.binding_id);
    if (!settings) continue;
    const players: ProofPlayer[] = a.players.map((p) => ({ username: p.username, telegramUserId: p.username ? null : p.telegram_user_id, label: p.label ?? (p.username ? `@${p.username}` : 'игрок') }));
    await runProof(ctx, {
      settings,
      kind: 'submit',
      teamName: a.team_name,
      tag: a.team_tag,
      captain: a.captain_username,
      teamKeyOverride: a.team_key,
      teamIdOverride: a.team_id,
      teamMatchOverride: a.team_match,
      players,
      sender: { id: Number(a.submitted_by) },
      replyTo: { chatId: Number(a.chat_id), threadId: a.thread_id, messageId: a.message_id },
    });
    n += 1;
  }
  return n;
}

/** Перепроверка закреплённых составов. Возвращает число команд с проблемами. */
export async function recheckRosters(ctx: BotContext, settings: ProofSettings, rosters: RosterForRecheck[], notifyCaptains: boolean): Promise<number> {
  let problems = 0;
  for (const r of rosters) {
    const players: ProofPlayer[] = r.members.map((m) => ({ username: m.username, telegramUserId: m.telegramUserId, label: m.username ? `@${m.username}` : `ID ${m.telegramUserId}` }));
    if (!players.length) continue;
    const result = await runProof(ctx, {
      settings: { ...settings, min: r.min },
      kind: 'recheck',
      teamName: r.teamName,
      teamKeyOverride: r.teamKey,
      teamIdOverride: r.teamId,
      teamMatchOverride: r.teamMatch,
      players,
      sender: { id: r.captainId },
      replyTo: { chatId: settings.chatId, threadId: settings.threadId, messageId: null },
    });
    if (result && result.status !== 'accepted') {
      problems += 1;
      if (notifyCaptains) {
        await ctx.data.enqueue({
          kind: 'send_text',
          payload: { chat_id: r.captainId, text: result.report },
          priority: REPLY_PRIORITY,
          chatId: r.captainId,
          recipient: r.captainId,
          tournamentId: r.tournamentId,
          maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
          jitterMaxMs: 0,
        });
      }
    }
  }
  return problems;
}
