/**
 * Автоматический размыкатель (6.13 ж): серия ошибок Telegram (сеть, 5xx, неверный токен) —
 * воркер делает паузу, затем пробует одну задачу. Время передаётся явно: так проще тестировать.
 */
export type BreakerState = 'closed' | 'open' | 'half_open';

export class CircuitBreaker {
  readonly threshold: number;
  readonly cooldownMs: number;
  private failures = 0;
  private openedAt: number | null = null;

  constructor(threshold = 5, cooldownMs = 30_000) {
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
  }

  state(now: number): BreakerState {
    if (this.openedAt === null) return 'closed';
    return now - this.openedAt >= this.cooldownMs ? 'half_open' : 'open';
  }

  /** Сколько ждать до следующей попытки (0 — можно работать). */
  waitMs(now: number): number {
    if (this.openedAt === null) return 0;
    return Math.max(0, this.openedAt + this.cooldownMs - now);
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
  }

  /** true — размыкатель только что разомкнулся (повод предупредить владельца). */
  recordFailure(now: number): boolean {
    this.failures += 1;
    if (this.state(now) === 'half_open') {
      this.openedAt = now;
      return false;
    }
    if (this.openedAt === null && this.failures >= this.threshold) {
      this.openedAt = now;
      return true;
    }
    return false;
  }

  failuresInRow(): number {
    return this.failures;
  }
}
