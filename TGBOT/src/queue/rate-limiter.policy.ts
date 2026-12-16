/**
 * Глобальный лимит запросов к Telegram (BOT_GLOBAL_RATE_PER_SEC): «ведро с токенами».
 * Паузы по отдельным чатам хранятся в БД (tg_chat_throttle), здесь — только общий поток.
 */
export class TokenBucket {
  readonly capacity: number;
  readonly refillPerMs: number;
  private tokens: number;
  private updatedAt: number;

  constructor(ratePerSec: number, burst: number = ratePerSec, now = 0) {
    this.capacity = Math.max(burst, 1);
    this.refillPerMs = Math.max(ratePerSec, 0.001) / 1000;
    this.tokens = this.capacity;
    this.updatedAt = now;
  }

  private refill(now: number): void {
    const elapsed = Math.max(0, now - this.updatedAt);
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerMs);
    this.updatedAt = now;
  }

  /** 0 — токен взят; иначе сколько мс подождать (токен не тратится). */
  tryTake(now: number): number {
    this.refill(now);
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return 0;
    }
    return Math.ceil((1 - this.tokens) / this.refillPerMs);
  }
}
