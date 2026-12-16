import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { getSystemHealth, listBackupRuns } from '@/features/system/system-health.service';
import { retryDeadJobAction, setQueueControlAction } from '@/features/system/system.actions';
import { jobKindLabel, jobStatus } from '@/features/telegram/telegram-status.helpers';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: 'warn' | 'danger' | 'ok' }) {
  const color = tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : tone === 'ok' ? 'text-ok' : '';
  return (
    <UiCard className="space-y-1">
      <div className="text-xs font-semibold uppercase tracking-widest text-muted">{label}</div>
      <div className={`text-3xl font-black tabular-nums ${color}`}>{value}</div>
    </UiCard>
  );
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export default async function SystemHealthPage() {
  await requirePagePermission('system.health.view', '/panel/system');
  const [h, backups] = await Promise.all([getSystemHealth(), listBackupRuns()]);
  const pending = h.stats.byStatus.pending ?? 0;
  const oldest = h.stats.oldestPendingSeconds;
  const globalPaused = h.controls.some((c) => c.scope === 'global' && c.paused);
  const st = h.runtime?.status ?? {};

  return (
    <div className="space-y-6">
      <UiPageHeader eyebrow="Только владелец" title="Здоровье системы" hint="Очередь бота, аварийные выключатели и задачи, которые не удалось отправить." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="В очереди" value={pending} tone={pending > 200 ? 'warn' : undefined} />
        <Stat label="Самая старая" value={oldest === null ? '—' : oldest < 120 ? `${Math.round(oldest)} с` : `${Math.round(oldest / 60)} мин`} tone={oldest !== null && oldest > 300 ? 'danger' : undefined} />
        <Stat label="Отправлено за час" value={h.stats.sentLastHour} tone="ok" />
        <Stat label="Не ушло за сутки" value={h.stats.deadLastDay} tone={h.stats.deadLastDay > 0 ? 'danger' : undefined} />
      </div>

      <UiCard as="section" className="space-y-3 p-5">
        <h2 className="font-bold">Бэкапы базы</h2>
        <p className="text-sm text-muted">Бот делает бэкап раз в сутки (по умолчанию в 05:00 МСК), присылает файл владельцу в Telegram и сохраняет в папку BACKUP_DIR. Сейчас — команда /backup боту в личку.</p>
        {backups.length === 0 ? (
          <p className="text-sm text-warn">Бэкапов ещё не было: проверьте, что бот запущен с новой версией.</p>
        ) : (
          <ul className="divide-y divide-line/60 text-sm">
            {backups.map((b) => (
              <li key={b.startedAt} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className={b.ok ? 'text-ok' : b.ok === false ? 'text-danger' : 'text-muted'}>{b.ok ? '✓' : b.ok === false ? '✕' : '…'}</span>
                <span className="tabular-nums">{formatDateTime(b.startedAt)}</span>
                {b.ok && <span className="text-muted">таблиц {b.tables} · строк {b.rows} · {b.bytes ? `${Math.max(1, Math.round(b.bytes / 1024))} КБ` : ''}</span>}
                {b.error && <span className="text-danger">{b.error}</span>}
              </li>
            ))}
          </ul>
        )}
      </UiCard>

      <UiCard as="section" className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Бот</h2>
          {h.runtime ? (
            <UiBadge tone={h.runtime.alive ? 'ok' : 'danger'} dot>
              {h.runtime.alive ? 'Работает' : 'Нет сигнала'}
            </UiBadge>
          ) : (
            <UiBadge tone="danger">Ни разу не запускался</UiBadge>
          )}
        </div>
        {h.runtime && (
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Последний сигнал</dt>
              <dd className="tabular-nums">{formatDateTime(h.runtime.heartbeatAt)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Режим</dt>
              <dd>{typeof st.mode === 'string' ? st.mode : '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Отправлено с запуска</dt>
              <dd className="tabular-nums">{num(st.sent) ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Ошибок с запуска</dt>
              <dd className="tabular-nums">{num(st.failed) ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Предохранитель</dt>
              <dd>{st.breaker === 'closed' ? 'в норме' : st.breaker === 'open' ? 'сработал — Telegram недоступен' : st.breaker === 'half_open' ? 'проверка связи' : '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Последний опрос</dt>
              <dd className="tabular-nums">{typeof st.last_poll_at === 'string' ? formatDateTime(st.last_poll_at) : '—'}</dd>
            </div>
            {typeof st.last_error === 'string' && (
              <div className="sm:col-span-2 text-xs text-warn">
                Последняя ошибка{typeof st.last_error_at === 'string' ? ` (${formatDateTime(st.last_error_at)})` : ''}: {st.last_error}
              </div>
            )}
          </dl>
        )}
        {Object.keys(h.stats.pendingByKind).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(h.stats.pendingByKind).map(([k, n]) => (
              <UiBadge key={k} tone="muted">
                {jobKindLabel(k)}: {n}
              </UiBadge>
            ))}
          </div>
        )}
      </UiCard>

      <UiCard as="section" className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Аварийные выключатели</h2>
          {globalPaused && <UiBadge tone="danger">Вся очередь на паузе</UiBadge>}
        </div>
        <p className="text-sm text-muted">Пауза не удаляет задачи: они ждут и уйдут после снятия. Каждое включение и снятие пишется в журнал.</p>
        {h.controls.length > 0 && (
          <ul className="divide-y divide-line/60 rounded-2xl border border-line">
            {h.controls.map((c) => (
              <li key={c.scope} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                <code className="text-hi">{c.scope}</code>
                {c.reason && <span className="text-muted">{c.reason}</span>}
                <span className="ml-auto text-xs text-muted">{formatDateTime(c.updatedAt)}</span>
                <UiActionForm action={setQueueControlAction} submitLabel="Снять паузу" variant="ghost" className="w-full sm:w-auto">
                  <input type="hidden" name="scope" value={c.scope} />
                </UiActionForm>
              </li>
            ))}
          </ul>
        )}
        <UiActionForm action={setQueueControlAction} submitLabel="Поставить на паузу" variant="danger" confirmLabel="Включить паузу" fieldLabels={{ scope: 'Область', reason: 'Причина' }}>
          <input type="hidden" name="paused" value="on" />
          <div className="grid gap-3 md:grid-cols-2">
            <UiInput id="ctl-scope" label="Область" name="scope" required defaultValue="global" hint="global · tournament:<id турнира> · kind:lobby_publish" />
            <UiInput id="ctl-reason" label="Причина" name="reason" maxLength={200} />
          </div>
        </UiActionForm>
      </UiCard>

      <UiCard as="section" className="space-y-3 p-5">
        <h2 className="text-lg font-bold">Не удалось отправить</h2>
        {h.dead.length === 0 ? (
          <p className="text-sm text-muted">Пусто — всё, что ставилось в очередь, ушло или устарело штатно.</p>
        ) : (
          <ul className="divide-y divide-line/60">
            {h.dead.map((d) => {
              const s = jobStatus(d.status);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                  <span className="text-xs tabular-nums text-muted">№{d.id}</span>
                  <span className="font-medium">{jobKindLabel(d.kind)}</span>
                  <UiBadge tone={s.tone}>{s.label}</UiBadge>
                  {d.tournamentTitle && <span className="text-muted">{d.tournamentTitle}</span>}
                  <span className="ml-auto text-xs text-muted">{formatDateTime(d.updatedAt)}</span>
                  {d.lastError && <p className="w-full text-xs text-warn">{d.lastError}</p>}
                  {d.status === 'dead' && (
                    <UiActionForm action={retryDeadJobAction} submitLabel="Повторить" variant="ghost" className="w-full sm:w-auto">
                      <input type="hidden" name="jobId" value={d.id} />
                    </UiActionForm>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </UiCard>

      {h.recentErrors.length > 0 && (
        <UiCard as="section" className="space-y-3 p-5">
          <h2 className="text-lg font-bold">Последние сбои отправки</h2>
          <ul className="space-y-1 text-xs">
            {h.recentErrors.map((e, i) => (
              <li key={`${e.jobId}-${i}`} className="flex flex-wrap gap-2">
                <span className="tabular-nums text-muted">{formatDateTime(e.at)}</span>
                <span className="text-hi">№{e.jobId}</span>
                <span>{e.event}</span>
                {e.http !== null && <span className="text-muted">HTTP {e.http}</span>}
                {e.detail && <span className="text-muted">{e.detail}</span>}
              </li>
            ))}
          </ul>
        </UiCard>
      )}
    </div>
  );
}
