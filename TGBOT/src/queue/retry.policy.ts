import type { TelegramFailure } from '../telegram/telegram-errors.policy.ts';

/**
 * Что делать с задачей после ошибки Telegram (6.13 е). Чистая функция с тестами.
 *  - 429 → строго retry_after + пауза всего чата;
 *  - сеть / 5xx → экспоненциальная пауза с jitter, затем dead по лимиту попыток (лимит — в БД);
 *  - таймаут после отправки: правку и удаление повторяем, новое сообщение — один раз с пометкой
 *    possible_duplicate (критичное — всегда);
 *  - 403 личного чата → needs_start / blocked; чат или тема пропали → привязка неактивна.
 */
export type Operation = 'send' | 'edit' | 'delete';

export type RetryDecision = {
  outcome: 'retry' | 'dead' | 'needs_start' | 'blocked' | 'skipped_no_binding';
  delayMs: number;
  chatPauseMs: number | null;
  possibleDuplicate: boolean;
  deactivateBinding: string | null;
  migrateToChatId: number | null;
  countsForBreaker: boolean;
};

export const MAX_BACKOFF_MS = 5 * 60 * 1000;

export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(1000 * 2 ** Math.max(attempt - 1, 0), MAX_BACKOFF_MS);
  return base + Math.floor(random() * 1000);
}

export function decideRetry(
  failure: TelegramFailure,
  job: { attempts: number; priority: number; uncertainAttempts: number; isPrivateChat: boolean; operation: Operation },
  random: () => number = Math.random,
): RetryDecision {
  const base: RetryDecision = {
    outcome: 'retry',
    delayMs: backoffMs(job.attempts, random),
    chatPauseMs: null,
    possibleDuplicate: false,
    deactivateBinding: null,
    migrateToChatId: null,
    countsForBreaker: false,
  };
  switch (failure.kind) {
    case 'rate_limited': {
      const ms = failure.retryAfterSec * 1000 + 250;
      return { ...base, delayMs: ms, chatPauseMs: ms };
    }
    case 'migrated':
      return { ...base, delayMs: 0, migrateToChatId: failure.migrateToChatId };
    case 'server':
      return { ...base, countsForBreaker: true };
    case 'unauthorized':
      return { ...base, delayMs: Math.max(base.delayMs, 60_000), countsForBreaker: true };
    case 'network': {
      if (!failure.uncertain || job.operation !== 'send') return { ...base, countsForBreaker: true };
      const critical = job.priority >= 100;
      if (critical || job.uncertainAttempts < 1) return { ...base, possibleDuplicate: true, countsForBreaker: true };
      return { ...base, outcome: 'dead', possibleDuplicate: true, countsForBreaker: true };
    }
    case 'forbidden':
      if (job.isPrivateChat) return { ...base, outcome: failure.reason === 'not_started' ? 'needs_start' : 'blocked' };
      return { ...base, outcome: 'skipped_no_binding', deactivateBinding: `бот потерял доступ к чату: ${failure.description}` };
    case 'chat_not_found':
      return job.isPrivateChat
        ? { ...base, outcome: 'needs_start' }
        : { ...base, outcome: 'skipped_no_binding', deactivateBinding: 'chat not found' };
    case 'thread_not_found':
      return { ...base, outcome: 'skipped_no_binding', deactivateBinding: 'тема удалена или закрыта' };
    case 'not_modified':
    case 'edit_target_missing':
    case 'delete_target_missing':
    case 'bad_request':
      // постоянная ошибка запроса: повтор ничего не изменит
      return { ...base, outcome: 'dead' };
  }
}
