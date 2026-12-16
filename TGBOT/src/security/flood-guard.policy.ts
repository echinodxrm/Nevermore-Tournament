import { TokenBucket } from '../queue/rate-limiter.policy.ts';

/**
 * SEC-27. Входящий флуд: лимит команд на пользователя и на чат. Лишние команды
 * игнорируются молча; при злоупотреблении пользователь блокируется на время.
 */
export type FloodVerdict = 'allow' | 'ignore' | 'blocked';

export type FloodGuardOptions = {
  userPerMinute: number;
  userBurst: number;
  chatPerMinute: number;
  abuseThreshold: number;
  blockMs: number;
};

export const DEFAULT_FLOOD_OPTIONS: FloodGuardOptions = { userPerMinute: 12, userBurst: 6, chatPerMinute: 40, abuseThreshold: 20, blockMs: 10 * 60_000 };

export class FloodGuard {
  private readonly options: FloodGuardOptions;
  private readonly users = new Map<number, { bucket: TokenBucket; ignored: number; windowStart: number; blockedUntil: number }>();
  private readonly chats = new Map<number, TokenBucket>();

  constructor(options: FloodGuardOptions = DEFAULT_FLOOD_OPTIONS) {
    this.options = options;
  }

  check(userId: number, chatId: number, now: number): FloodVerdict {
    let user = this.users.get(userId);
    if (!user) {
      user = { bucket: new TokenBucket(this.options.userPerMinute / 60, this.options.userBurst, now), ignored: 0, windowStart: now, blockedUntil: 0 };
      this.users.set(userId, user);
    }
    if (user.blockedUntil > now) return 'blocked';
    let chat = this.chats.get(chatId);
    if (!chat) {
      chat = new TokenBucket(this.options.chatPerMinute / 60, Math.ceil(this.options.chatPerMinute / 4), now);
      this.chats.set(chatId, chat);
    }
    if (user.bucket.tryTake(now) > 0 || chat.tryTake(now) > 0) {
      if (now - user.windowStart > 60_000) {
        user.windowStart = now;
        user.ignored = 0;
      }
      user.ignored += 1;
      if (user.ignored >= this.options.abuseThreshold) {
        user.blockedUntil = now + this.options.blockMs;
        return 'blocked';
      }
      return 'ignore';
    }
    return 'allow';
  }

  /** Очистка давно неактивных записей (вызывается периодически). */
  prune(now: number, idleMs = 30 * 60_000): void {
    for (const [id, u] of this.users) if (u.blockedUntil < now && now - u.windowStart > idleMs) this.users.delete(id);
    if (this.chats.size > 5000) this.chats.clear();
  }
}
