import { formatDateTime } from '@/lib/helpers.format';
import type { SubscriptionState } from '@/features/billing/subscription.policy';

/** Уведомление о подписке: истекла, или осталось 7/3/1 день (раздел 4). */
export function SubscriptionBanner({ state }: { state: SubscriptionState }) {
  if (state.kind === 'not_required') return null;
  if (state.kind === 'expired') {
    return (
      <div role="alert" className="rounded-card border border-danger/40 bg-danger/10 p-4 text-sm">
        <div className="font-semibold text-danger">Подписка истекла</div>
        <p className="mt-1 text-white/85">
          Создание турниров и рассылки бота заблокированы. Текущие турниры доступны для просмотра и правок. Чтобы продлить, напишите владельцу
          платформы.
        </p>
      </div>
    );
  }
  if (state.noticeDay === null) return null;
  return (
    <div role="status" className="rounded-card border border-warn/40 bg-warn/10 p-4 text-sm">
      <div className="font-semibold text-warn">
        Подписка заканчивается через {state.daysLeft} {state.daysLeft === 1 ? 'день' : state.daysLeft < 5 ? 'дня' : 'дней'}
      </div>
      <p className="mt-1 text-white/85">Действует до {formatDateTime(state.expiresAt)} МСК. Продлите заранее, чтобы бот не остановил рассылки.</p>
    </div>
  );
}
