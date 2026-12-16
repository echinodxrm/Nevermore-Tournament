/**
 * Антиспам заявок /proof. Капитан подписывается и шлёт заявку снова и снова — бот не должен
 * отвечать на каждую новым отчётом:
 *  • одна и та же заявка (тот же текст) в теме за 5 минут — молча игнорируется;
 *  • от одного человека в теме — не чаще раза в 20 секунд (предупреждение не чаще раза в минуту);
 *  • повторная заявка той же команды за 15 минут заменяет прошлый отчёт (старый удаляется).
 */
const DUPLICATE_MS = 5 * 60_000;
const COOLDOWN_MS = 20_000;
const WARN_MS = 60_000;
const REPLACE_MS = 15 * 60_000;

export type AntispamVerdict = 'ok' | 'duplicate' | 'cooldown' | 'cooldown_silent';

export function submissionFingerprint(text: string): string {
  return text.toLowerCase().replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim();
}

export class ProofAntispam {
  private readonly seen = new Map<string, number>();
  private readonly lastBySender = new Map<string, number>();
  private readonly warned = new Map<string, number>();
  private readonly reports = new Map<string, { jobId: number; at: number }>();

  check(threadKey: string, senderId: number, fingerprint: string, now: number): AntispamVerdict {
    this.prune(now);
    const dupKey = `${threadKey}|${fingerprint}`;
    const seenAt = this.seen.get(dupKey);
    if (seenAt !== undefined && now - seenAt < DUPLICATE_MS) return 'duplicate';
    const senderKey = `${threadKey}|${senderId}`;
    const last = this.lastBySender.get(senderKey);
    if (last !== undefined && now - last < COOLDOWN_MS) {
      const w = this.warned.get(senderKey);
      if (w !== undefined && now - w < WARN_MS) return 'cooldown_silent';
      this.warned.set(senderKey, now);
      return 'cooldown';
    }
    this.seen.set(dupKey, now);
    this.lastBySender.set(senderKey, now);
    return 'ok';
  }

  /** Прошлый отчёт той же команды в этой теме (для замены), если он свежий. */
  previousReport(threadKey: string, teamKey: string, now: number): number | null {
    const r = this.reports.get(`${threadKey}|${teamKey}`);
    return r && now - r.at < REPLACE_MS ? r.jobId : null;
  }

  rememberReport(threadKey: string, teamKey: string, jobId: number, now: number): void {
    this.reports.set(`${threadKey}|${teamKey}`, { jobId, at: now });
  }

  prune(now: number): void {
    if (this.seen.size + this.lastBySender.size + this.reports.size < 4000) return;
    for (const [k, at] of this.seen) if (now - at > DUPLICATE_MS) this.seen.delete(k);
    for (const [k, at] of this.lastBySender) if (now - at > COOLDOWN_MS) this.lastBySender.delete(k);
    for (const [k, at] of this.warned) if (now - at > WARN_MS) this.warned.delete(k);
    for (const [k, r] of this.reports) if (now - r.at > REPLACE_MS) this.reports.delete(k);
  }
}
