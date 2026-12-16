/**
 * Ошибки с понятным пользователю текстом и стабильным кодом (9.4).
 * Сообщение `userMessage` можно показывать в интерфейсе; детали — только в логах.
 */
export type AppErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'validation'
  | 'conflict'
  | 'rate_limited'
  | 'subscription_expired'
  | 'bad_origin'
  | 'internal';

const DEFAULT_MESSAGES: Record<AppErrorCode, string> = {
  unauthorized: 'Нужно войти в аккаунт',
  forbidden: 'Недостаточно прав для этого действия',
  not_found: 'Не найдено',
  validation: 'Проверьте заполнение полей',
  conflict: 'Данные уже изменились или конфликтуют с существующими',
  rate_limited: 'Слишком много попыток, попробуйте позже',
  subscription_expired: 'Подписка истекла: создание турниров и рассылки недоступны',
  bad_origin: 'Запрос отклонён: неизвестный источник',
  internal: 'Что-то пошло не так. Попробуйте ещё раз',
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly userMessage: string;
  readonly fieldErrors?: Record<string, string>;

  constructor(code: AppErrorCode, userMessage?: string, fieldErrors?: Record<string, string>) {
    super(userMessage ?? DEFAULT_MESSAGES[code]);
    this.name = 'AppError';
    this.code = code;
    this.userMessage = userMessage ?? DEFAULT_MESSAGES[code];
    this.fieldErrors = fieldErrors;
  }
}

export function httpStatusFor(code: AppErrorCode): number {
  switch (code) {
    case 'unauthorized':
      return 401;
    case 'forbidden':
    case 'bad_origin':
    case 'subscription_expired':
      return 403;
    case 'not_found':
      return 404;
    case 'validation':
      return 422;
    case 'conflict':
      return 409;
    case 'rate_limited':
      return 429;
    default:
      return 500;
  }
}
