import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listAds, type PanelAd } from '@/features/ads/ads.service';
import { deleteAdAction, saveAdAction } from '@/features/ads/ads.actions';
import { AD_SLOTS, AD_SLOT_LABELS } from '@/features/ads/ads.helpers';

export const dynamic = 'force-dynamic';

const SLOT_OPTIONS = AD_SLOTS.map((s) => ({ value: s, label: AD_SLOT_LABELS[s] }));

/** datetime-local в МСК для поля формы. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 3 * 3_600_000);
  return d.toISOString().slice(0, 16);
}

function AdFields({ ad }: { ad?: PanelAd }) {
  return (
    <>
      {ad && <input type="hidden" name="id" value={ad.id} />}
      <UiSelect label="Где показывать" name="slot" options={SLOT_OPTIONS} defaultValue={ad?.slot ?? 'home_top'} />
      <UiInput label="Заголовок" name="title" defaultValue={ad?.title} maxLength={80} required />
      <UiInput label="Подпись" name="subtitle" defaultValue={ad?.subtitle ?? ''} maxLength={160} hint="Необязательно" />
      <UiInput label="Ссылка" name="linkUrl" type="url" defaultValue={ad?.linkUrl} placeholder="https://t.me/…" required hint="Только https. Переход идёт через сайт — считаются клики." />
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Баннер</span>
        <input
          name="file"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white"
        />
        <span className="block text-xs text-muted">{ad?.imageUrl ? 'Оставьте пустым, чтобы не менять. ' : ''}Широкий, например 1200×300. Без баннера — карточка с текстом.</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <UiInput label="Показ с (МСК)" name="startsAt" type="datetime-local" defaultValue={toLocalInput(ad?.startsAt ?? null)} />
        <UiInput label="Показ до (МСК)" name="endsAt" type="datetime-local" defaultValue={toLocalInput(ad?.endsAt ?? null)} />
        <UiInput label="Порядок" name="position" type="number" min={0} max={1000} defaultValue={ad?.position ?? 0} hint="Меньше — выше" />
      </div>
      <UiCheckbox label="Показывать" name="isActive" defaultChecked={ad?.isActive ?? true} />
    </>
  );
}

export default async function AdsPage() {
  const user = await requirePagePermission('site.appearance', '/panel/ads');
  const ads = await listAds(user);
  const totalClicks = ads.reduce((n, a) => n + a.clicks, 0);

  return (
    <div className="space-y-6">
      <UiPageHeader eyebrow="Владелец" title="Реклама" hint="Баннер и ссылка в выбранном месте сайта или Mini App. Даты необязательны: без них объявление показывается, пока включено." />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <section className="space-y-4">
          <p className="text-sm text-muted">
            Объявлений: {ads.length} · переходов всего: <b className="text-white tabular-nums">{totalClicks}</b>
          </p>
          {ads.length === 0 ? (
            <StateEmpty title="Рекламы пока нет" hint="Добавьте первое объявление справа." />
          ) : (
            <ul className="space-y-4">
              {ads.map((a) => (
                <li key={a.id}>
                  <UiCard className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <UiBadge tone={a.live ? 'ok' : 'muted'}>{a.live ? 'Показывается' : a.isActive ? 'Вне дат' : 'Выключено'}</UiBadge>
                      <span className="text-sm text-muted">{AD_SLOT_LABELS[a.slot]}</span>
                      <span className="ml-auto text-sm tabular-nums">{a.clicks} переходов</span>
                    </div>
                    {a.imageUrl && <img src={a.imageUrl} alt="" className="max-h-32 w-full rounded-xl border border-line object-cover" />}
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold">
                        {a.title} <span className="font-normal text-muted">— изменить</span>
                      </summary>
                      <div className="mt-4 space-y-4">
                        <UiActionForm action={saveAdAction} submitLabel="Сохранить">
                          <AdFields ad={a} />
                        </UiActionForm>
                        <UiActionForm action={deleteAdAction} submitLabel="Удалить" variant="danger" confirmLabel="Да, удалить объявление" className="">
                          <input type="hidden" name="id" value={a.id} />
                        </UiActionForm>
                      </div>
                    </details>
                  </UiCard>
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside>
          <UiCard className="space-y-4">
            <h2 className="font-bold">Новое объявление</h2>
            <UiActionForm action={saveAdAction} submitLabel="Добавить" resetOnSuccess>
              <AdFields />
            </UiActionForm>
          </UiCard>
        </aside>
      </div>
    </div>
  );
}
