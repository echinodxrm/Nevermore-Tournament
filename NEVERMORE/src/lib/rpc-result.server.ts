import 'server-only';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';

/** Ответ атомарных RPC этапа 2: jsonb { ok: true, ... } или { ok: false, error: 'code', ... }. */
export type RpcOutcome = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; data: Record<string, unknown> };

export function readRpcOutcome(value: unknown, context: string): RpcOutcome {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof (value as { ok?: unknown }).ok !== 'boolean') {
    logger.error('rpc.bad_shape', { context });
    throw new AppError('internal');
  }
  const data = value as Record<string, unknown>;
  if (data.ok === true) return { ok: true, data };
  return { ok: false, code: typeof data.error === 'string' ? data.error : 'unknown', data };
}

/** Код ошибки RPC → AppError с понятным текстом (неизвестный код — общая ошибка, детали в логах). */
export function rpcFailure(code: string, messages: Record<string, string>, context: string): AppError {
  const message = messages[code];
  if (message) return new AppError(code === 'revision_conflict' || code === 'slot_taken' ? 'conflict' : 'validation', message);
  logger.error('rpc.unknown_error', { context, code });
  return new AppError('internal');
}

export function numberField(data: Record<string, unknown>, key: string): number | null {
  const v = data[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function stringField(data: Record<string, unknown>, key: string): string | null {
  const v = data[key];
  return typeof v === 'string' ? v : null;
}
