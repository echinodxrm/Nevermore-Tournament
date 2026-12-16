import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { loadOr404, requirePageUser } from '@/features/auth/auth.guards';
import { getPaymentSettings, listPayments } from '@/features/payments/payments.service';
import { addPaymentsAction, deletePaymentAction, rebuildSheetAction, savePaymentSettingsAction } from '@/features/payments/payments.actions';
import { CURRENCIES, formatMoney } from '@/features/payments/payments.parser';
import { getServerEnv } from '@/config/env.config';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function TournamentPaymentsPage({ params }: { params: { id: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/payments`);
  const { data, settings } = await loadOr404(async () => ({
    data: await listPayments(user, params.id),
    settings: await getPaymentSettings(user, params.id),
  }));
  const env = getServerEnv();
  const { payments, stages, byStage } = data;
  const sheetBadge = !settings.enabled ? { tone: 'muted' as const, text: 'Выключена' } : settings.sheetState?.lastError ? { tone: 'danger' as const, text: 'Ошибка' } : settings.sheetState?.pending ? { tone: 'warn' as const, text: 'Обновляется' } : { tone: 'ok' as const, text: 'Актуальна' };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <section aria-label="Заработано по стадиям" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {byStage.map((s) => (
            <UiCard key={s.stageId ?? 'none'} className="nm-row-in space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold uppercase tracking-wide text-muted">{s.name}</span>
                <UiBadge tone={s.count ? 'ok' : 'muted'}>{s.count} слот.</UiBadge>
              </div>
              <div className="font-display text-2xl font-extrabold tabular-nums text-gold">
                {s.totals.length ? s.totals.map((t) => formatMoney(t.amount, t.currency)).join(' + ') : '—'}
              </div>
            </UiCard>
          ))}
        </section>
        <UiCard as="section" className="space-y-4 p-5">
          <h2 className="text-lg font-bold">Оплаты и чеки</h2>
          {payments.length === 0 ? (
            <StateEmpty title="Оплат ещё нет" hint="Впишите их справа или пишите в закрытую группу бота после /payments — сюда попадёт всё, вместе с чеками." />
          ) : (
            <ul className="divide-y divide-line/60 rounded-2xl border border-line">
              {payments.map((p) => (
                <li key={p.id} className="nm-row-in flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{p.teamName}</div>
                    <div className="flex flex-wrap gap-x-2 text-xs text-muted">
                      {p.stageName && <span>{p.stageName}{p.groupName ? ` · ${p.groupName}` : ''}</span>}
                      {p.payer && <span>{p.payer}</span>}
                      <span>{formatDateTime(p.paidAt)}</span>
                      <span>{p.source === 'telegram' ? 'из Telegram' : 'панель'}</span>
                      {p.note && <span className="italic">{p.note}</span>}
                    </div>
                  </div>
                  {p.receiptToken && (
                    <a href={`/receipt/${p.receiptToken}`} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-accent-text underline-offset-2 hover:underline">
                      📎 чек
                    </a>
                  )}
                  <span className="font-bold tabular-nums">{formatMoney(p.amount, p.currency)}</span>
                  <UiActionForm action={deletePaymentAction} submitLabel="Удалить" variant="subtle" confirmLabel="Удалить оплату" className="">
                    <input type="hidden" name="tournamentId" value={params.id} />
                    <input type="hidden" name="paymentId" value={p.id} />
                  </UiActionForm>
                </li>
              ))}
            </ul>
          )}
        </UiCard>
      </div>
      <aside className="space-y-4">
        <UiCard className="space-y-3 p-5">
          <h2 className="font-bold">Записать оплату</h2>
          {stages.length === 0 ? (
            <p className="text-sm text-muted">Сначала создайте стадии турнира.</p>
          ) : (
            <UiActionForm action={addPaymentsAction} submitLabel="Записать" resetOnSuccess fieldLabels={{ text: 'Оплаты', currency: 'Валюта', stageId: 'Стадия' }}>
              <input type="hidden" name="tournamentId" value={params.id} />
              <UiSelect label="Стадия" name="stageId" options={stages.map((s) => ({ value: s.id, label: s.name }))} />
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium text-white/90">Строкой или списком</span>
                <textarea
                  name="text"
                  rows={4}
                  required
                  maxLength={4000}
                  placeholder={'HyperPower 500 @iamx_o\nVortex Crush 500 @zkzmk11'}
                  className="w-full rounded-xl border border-line bg-black/30 px-4 py-3 text-sm text-white outline-none transition placeholder:text-muted/60 focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
              </label>
              <UiSelect label="Валюта, если не указана" name="currency" defaultValue="RUB" options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium text-white/90">Чек (необязательно)</span>
                <input type="file" name="receipt" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm text-muted file:mr-3 file:rounded-xl file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" />
              </label>
            </UiActionForm>
          )}
          <p className="text-xs text-muted">
            Из Telegram: бот — админ закрытой группы, отправьте <code className="text-accent-text">/payments</code>, выберите турнир и стадию. Дальше пишите оплаты строками или присылайте фото чека с подписью.
          </p>
        </UiCard>
        <UiCard className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold">Google Таблица</h2>
            <UiBadge tone={sheetBadge.tone}>{sheetBadge.text}</UiBadge>
          </div>
          <p className="text-sm text-muted">На каждый турнир бот ведёт отдельный лист: название турнира, стадии, сколько заработано за стадию и все чеки со ссылками.</p>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted">
            <li>Создайте таблицу в Google Таблицах (или возьмите свою).</li>
            <li>
              «Настройки доступа» → добавьте {env.GOOGLE_SERVICE_ACCOUNT_EMAIL ? <code className="break-all text-hi">{env.GOOGLE_SERVICE_ACCOUNT_EMAIL}</code> : 'e-mail сервисного аккаунта площадки'} как «Редактор».
            </li>
            <li>Вставьте ссылку ниже — листы турниров появятся сами.</li>
          </ol>
          {!env.GOOGLE_SERVICE_ACCOUNT_EMAIL && <p className="text-xs text-warn">На площадке не настроен сервисный аккаунт Google — оплаты пока хранятся только здесь.</p>}
          <UiActionForm action={savePaymentSettingsAction} submitLabel="Сохранить" variant="ghost">
            <UiInput label="Ссылка на таблицу" name="sheet" defaultValue={settings.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}` : ''} placeholder="https://docs.google.com/spreadsheets/d/…" />
            <UiCheckbox name="enabled" label="Вести листы турниров в этой таблице" defaultChecked={settings.enabled} />
          </UiActionForm>
          {(settings.sheetState?.lastError ?? settings.lastError) && (
            <p className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-xs text-danger">{settings.sheetState?.lastError ?? settings.lastError}</p>
          )}
          {settings.sheetState?.syncedAt && <p className="text-xs text-muted">Лист обновлён {formatDateTime(settings.sheetState.syncedAt)}</p>}
          {settings.enabled && (
            <UiActionForm action={rebuildSheetAction} submitLabel="Пересобрать лист сейчас" variant="subtle" className="">
              <input type="hidden" name="tournamentId" value={params.id} />
            </UiActionForm>
          )}
          <p className="text-xs text-muted">Лист перезаписывается целиком — свои пометки делайте на других листах таблицы.</p>
        </UiCard>
      </aside>
    </div>
  );
}
