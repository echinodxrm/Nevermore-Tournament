import type { UiBadgeTone } from '@/components/ui/UiBadge';

/** Подписи задач и статусов очереди для панели (одни и те же в турнире и в «Здоровье системы»). */
export const JOB_KIND_LABELS: Record<string, string> = {
  teamlist_publish: 'Список команд',
  teamlist_delete: 'Удаление списка',
  lobby_publish: 'ID и пароль',
  lobby_delete: 'Удаление ID и пароля',
  send_text: 'Сообщение',
  edit_text: 'Правка сообщения',
  delete_message: 'Удаление сообщения',
  advent_reward: 'Адвент: подарок',
  advent_daily: 'Адвент: напоминание',
};

export const JOB_STATUS: Record<string, { label: string; tone: UiBadgeTone }> = {
  pending: { label: 'В очереди', tone: 'muted' },
  processing: { label: 'Отправляется', tone: 'hi' },
  sent: { label: 'Отправлено', tone: 'ok' },
  dead: { label: 'Не удалось', tone: 'danger' },
  expired: { label: 'Устарело', tone: 'muted' },
  cancelled: { label: 'Отменено', tone: 'muted' },
  superseded: { label: 'Заменено новым', tone: 'muted' },
  skipped_no_binding: { label: 'Нет привязки', tone: 'warn' },
  blocked_subscription: { label: 'Подписка истекла', tone: 'warn' },
  needs_start: { label: 'Ждёт /start', tone: 'warn' },
  blocked: { label: 'Бот заблокирован', tone: 'danger' },
};

export function jobKindLabel(kind: string): string {
  return JOB_KIND_LABELS[kind] ?? kind;
}

export function jobStatus(status: string): { label: string; tone: UiBadgeTone } {
  return JOB_STATUS[status] ?? { label: status, tone: 'muted' };
}
