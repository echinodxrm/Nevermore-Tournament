/**
 * Классификация ответов Telegram Bot API (6.13 е). Чистая функция: решение о повторе
 * принимает retry.policy, здесь только «что случилось».
 */
export type TelegramFailure =
  | { kind: 'rate_limited'; retryAfterSec: number; status: 429; description: string }
  | { kind: 'not_modified'; status: 400; description: string }
  | { kind: 'migrated'; migrateToChatId: number; status: 400; description: string }
  | { kind: 'edit_target_missing'; status: 400; description: string }
  | { kind: 'delete_target_missing'; status: 400; description: string }
  | { kind: 'chat_not_found'; status: 400 | 403; description: string }
  | { kind: 'thread_not_found'; status: 400; description: string }
  | { kind: 'forbidden'; reason: 'blocked' | 'not_started' | 'kicked' | 'other'; status: 403; description: string }
  | { kind: 'bad_request'; status: number; description: string }
  | { kind: 'unauthorized'; status: number; description: string }
  | { kind: 'server'; status: number; description: string }
  | { kind: 'network'; uncertain: boolean; status: null; description: string };

export type ApiErrorBody = { error_code?: number; description?: string; parameters?: { retry_after?: number; migrate_to_chat_id?: number } };

export function classifyApiError(httpStatus: number, body: ApiErrorBody | null): TelegramFailure {
  const status = body?.error_code ?? httpStatus;
  const description = (body?.description ?? `HTTP ${httpStatus}`).slice(0, 300);
  const d = description.toLowerCase();
  const params = body?.parameters ?? {};

  if (status === 429) {
    const retry = typeof params.retry_after === 'number' && params.retry_after > 0 ? params.retry_after : 5;
    return { kind: 'rate_limited', retryAfterSec: Math.min(retry, 3600), status: 429, description };
  }
  if (typeof params.migrate_to_chat_id === 'number') {
    return { kind: 'migrated', migrateToChatId: params.migrate_to_chat_id, status: 400, description };
  }
  if (status === 401 || (status === 404 && d === 'not found')) return { kind: 'unauthorized', status, description };
  if (status === 403) {
    if (d.includes('blocked by the user') || d.includes('user is deactivated')) return { kind: 'forbidden', reason: 'blocked', status: 403, description };
    if (d.includes("can't initiate conversation") || d.includes('bot can\'t send messages to bots')) {
      return { kind: 'forbidden', reason: 'not_started', status: 403, description };
    }
    if (d.includes('kicked') || d.includes('not a member') || d.includes('chat was deleted')) return { kind: 'forbidden', reason: 'kicked', status: 403, description };
    if (d.includes('chat not found')) return { kind: 'chat_not_found', status: 403, description };
    return { kind: 'forbidden', reason: 'other', status: 403, description };
  }
  if (status === 400) {
    if (d.includes('message is not modified')) return { kind: 'not_modified', status: 400, description };
    if (d.includes('message to edit not found')) return { kind: 'edit_target_missing', status: 400, description };
    if (d.includes('message to delete not found') || d.includes("message can't be deleted")) return { kind: 'delete_target_missing', status: 400, description };
    if (d.includes('chat not found')) return { kind: 'chat_not_found', status: 400, description };
    if (d.includes('message thread not found') || d.includes('topic_closed') || d.includes('topic_deleted')) {
      return { kind: 'thread_not_found', status: 400, description };
    }
    return { kind: 'bad_request', status: 400, description };
  }
  if (status >= 500) return { kind: 'server', status, description };
  return { kind: 'bad_request', status, description };
}
