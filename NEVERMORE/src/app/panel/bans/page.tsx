import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { requirePagePermission, toActor } from '@/features/auth/auth.guards';
import { can } from '@/features/roles/permissions.policy';
import { listBans } from '@/features/bans/bans.service';
import { createBanAction, deleteBanAction } from '@/features/bans/bans.actions';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function BansPage() {
  const user = await requirePagePermission('bans.manage', '/panel/bans');
  const bans = await listBans(user);
  const platform = can(toActor(user), 'bans.platform');
  const active = bans.filter((b) => b.active);
  const expired = bans.filter((b) => !b.active);

  return (
    <div className="space-y-8">
      <UiPageHeader
        title="Бан-лист"
        hint="Игрок из списка не засчитывается в состав при проверке пруфов (/proof) и перепроверке перед стартом — команда увидит «🚫 в бан-листе». Ваш список действует в ваших турнирах, общий список площадки — во всех."
      />

      <UiCard as="section" className="space-y-4 p-5 md:p-6">
        <h2 className="nm-section-title">Добавить игрока</h2>
        <UiActionForm action={createBanAction} submitLabel="В бан-лист" pendingText="Добавляем…" resetOnSuccess fieldLabels={{ target: 'Игрок', reason: 'Причина', days: 'Срок', kind: 'Тип' }}>
          <div className="grid gap-4 md:grid-cols-[180px_1fr_140px]">
            <UiSelect
              label="По чему"
              name="kind"
              defaultValue="username"
              options={[
                { value: 'username', label: 'Ник Telegram' },
                { value: 'telegram', label: 'Telegram ID' },
                { value: 'pubg', label: 'PUBG ID' },
              ]}
            />
            <UiInput label="Игрок" name="target" required maxLength={40} placeholder="@nickname, 123456789 или PUBG ID" hint="Ник подойдёт, если игрок хоть раз писал боту" />
            <UiInput label="Срок, дней" name="days" type="number" min={0} max={3650} defaultValue={0} hint="0 — навсегда" />
          </div>
          <UiInput label="Причина" name="reason" required minLength={3} maxLength={300} placeholder="Играл за чужой аккаунт в Winter Cup" hint="Видна только организаторам" />
          {platform && <UiCheckbox label="Бан площадки" name="platform" hint="Действует во всех турнирах всех организаторов" />}
        </UiActionForm>
      </UiCard>

      {bans.length === 0 ? (
        <StateEmpty title="Бан-лист пуст" hint="Добавьте игрока, если он играл за чужой аккаунт или нарушал правила." />
      ) : (
        <section className="space-y-3">
          <h2 className="nm-section-title">Действуют · {active.length}</h2>
          <ul className="nm-edge divide-y divide-line/60 overflow-hidden rounded-card">
            {[...active, ...expired].map((b) => {
              const mine = b.scope === 'own' || platform;
              return (
                <li key={b.id} className={`flex flex-wrap items-center gap-3 p-4 ${b.active ? '' : 'opacity-50'}`}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        {b.username ? `@${b.username}` : b.telegramUserId ? `Telegram ${b.telegramUserId}` : `PUBG ${b.pubgId}`}
                      </span>
                      {b.pubgId && b.telegramUserId && <span className="text-sm text-muted">PUBG {b.pubgId}</span>}
                      <UiBadge tone={b.scope === 'platform' ? 'accent' : 'muted'}>{b.scope === 'platform' ? 'Площадка' : 'Мой список'}</UiBadge>
                      {!b.active && <UiBadge>Истёк</UiBadge>}
                    </div>
                    <p className="text-sm text-white/80">{b.reason}</p>
                    <p className="text-xs text-muted">
                      {formatDateTime(b.createdAt)}
                      {b.createdBy ? `, ${b.createdBy}` : ''}
                      {b.expiresAt ? `, до ${formatDateTime(b.expiresAt)}` : ', навсегда'}
                    </p>
                  </div>
                  {mine && (
                    <UiActionForm action={deleteBanAction} submitLabel="Снять" variant="ghost" confirmLabel="Снять бан" className="">
                      <input type="hidden" name="banId" value={b.id} />
                    </UiActionForm>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
