/** Жалобы на результаты: окно подачи, тексты ошибок, таймер очереди. Чистый модуль. */

export const DISPUTE_WINDOW_MINUTES = 30;
/** Ориентир для судей: жалоба старше — подсвечивается в очереди */
export const DISPUTE_SLA_MINUTES = 15;

export function disputeWindowEndsAt(publishedAt: string, minutes = DISPUTE_WINDOW_MINUTES): string {
  return new Date(new Date(publishedAt).getTime() + minutes * 60_000).toISOString();
}

export const DISPUTE_ERRORS: Record<string, string> = {
  not_found: 'Игра не найдена',
  not_published: 'Результаты этой игры ещё не опубликованы',
  window_closed: `Жалобу можно подать в течение ${DISPUTE_WINDOW_MINUTES} минут после публикации результатов`,
  not_captain: 'Оспорить результат может только капитан команды из этой игры',
  already_open: 'Ваша жалоба по этой игре уже на рассмотрении',
  too_many: 'По этой игре подано максимум жалоб',
};

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** «ждёт 7 мин», «ждёт 1 ч 20 мин» и признак просрочки ориентира. */
export function waitingLabel(createdAt: string, now: Date = new Date()): { text: string; overdue: boolean } {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(createdAt).getTime()) / 60_000));
  const text = minutes < 60 ? `ждёт ${minutes} мин` : `ждёт ${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
  return { text, overdue: minutes >= DISPUTE_SLA_MINUTES };
}

/** Сколько минут осталось на подачу (0 — окно закрыто). */
export function minutesLeft(windowEndsAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(windowEndsAt).getTime() - now.getTime()) / 60_000));
}
