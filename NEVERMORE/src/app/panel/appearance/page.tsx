import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { getAppearanceSettings } from '@/features/appearance/appearance.service';
import { saveThemeAction, setMascotAction } from '@/features/appearance/appearance.actions';
import { DEFAULT_SCHEDULE, THEMES, THEME_HINTS, THEME_LABELS, orthodoxEaster, type ThemeId } from '@/features/appearance/theme.helpers';

export const dynamic = 'force-dynamic';

/** Свотч темы: цвет акцента берётся из той же CSS-переменной, что и на сайте. */
function Swatch({ theme }: { theme: ThemeId }) {
  return (
    <span data-theme={theme} aria-hidden className="inline-flex h-5 w-5 shrink-0 rounded-full border border-white/20 bg-accent shadow-glow" />
  );
}

export default async function AppearancePage() {
  const user = await requirePagePermission('site.appearance', '/panel/appearance');
  const s = await getAppearanceSettings(user);
  const year = new Date().getUTCFullYear();
  const easter = orthodoxEaster(year);
  const byTheme = new Map(s.schedule.map((w) => [w.theme, w]));
  const defaults = new Map(DEFAULT_SCHEDULE.map((w) => [w.theme, w]));

  return (
    <div className="space-y-6">
      <UiPageHeader
        eyebrow="Владелец"
        title="Оформление"
        hint="Сезонная тема меняет акцентный цвет, украшения фона и маскота сразу на сайте, в панели и в Mini App."
      />

      <UiCard className="space-y-2">
        <p className="text-sm text-muted">Сейчас на сайте</p>
        <p className="flex items-center gap-3 text-xl font-bold">
          <Swatch theme={s.current} /> {THEME_LABELS[s.current]}
          <UiBadge tone="muted">{s.mode === 'manual' ? 'вручную' : 'по датам'}</UiBadge>
        </p>
      </UiCard>

      <UiCard>
        <UiActionForm action={saveThemeAction} submitLabel="Сохранить темы" className="space-y-6">
          <fieldset className="space-y-2">
            <legend className="mb-2 font-semibold">Как включать</legend>
            <label className="flex items-start gap-3 rounded-2xl border border-line p-3">
              <input type="radio" name="mode" value="auto" defaultChecked={s.mode === 'auto'} className="mt-1 h-4 w-4 accent-accent" />
              <span>
                <span className="block font-medium">По датам</span>
                <span className="text-sm text-muted">Тема включается и выключается сама по периодам ниже (по Москве).</span>
              </span>
            </label>
            <label className="flex items-start gap-3 rounded-2xl border border-line p-3">
              <input type="radio" name="mode" value="manual" defaultChecked={s.mode === 'manual'} className="mt-1 h-4 w-4 accent-accent" />
              <span className="flex-1">
                <span className="block font-medium">Вручную</span>
                <span className="text-sm text-muted">Всегда одна выбранная тема, даты не учитываются.</span>
                <select
                  name="manualTheme"
                  defaultValue={s.manualTheme}
                  aria-label="Тема вручную"
                  className="mt-2 block w-full rounded-xl border border-line bg-raised px-3 py-2.5 text-sm focus:border-accent focus:outline-none sm:w-72"
                >
                  {THEMES.map((t) => (
                    <option key={t} value={t}>
                      {THEME_LABELS[t]}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-2 font-semibold">Периоды (по датам)</legend>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
              {THEMES.filter((t): t is Exclude<ThemeId, 'default'> => t !== 'default').map((t) => {
                const w = byTheme.get(t) ?? defaults.get(t)!;
                const auto = w.from === 'auto';
                return (
                  <li key={t} className="grid gap-3 p-3 sm:grid-cols-[1fr_auto] sm:items-center">
                    <label className="flex items-center gap-3">
                      <input type="checkbox" name={`on_${t}`} defaultChecked={byTheme.has(t)} className="h-4 w-4 accent-accent" />
                      <Swatch theme={t} />
                      <span>
                        <span className="block font-medium">{THEME_LABELS[t]}</span>
                        <span className="text-xs text-muted">{THEME_HINTS[t]}</span>
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <input
                        name={`from_${t}`}
                        defaultValue={auto ? '' : w.from}
                        placeholder="ММ-ДД"
                        inputMode="numeric"
                        pattern="\d{2}-\d{2}"
                        aria-label={`${THEME_LABELS[t]}: с`}
                        className="w-24 rounded-xl border border-line bg-raised px-3 py-2 tabular-nums focus:border-accent focus:outline-none"
                      />
                      <span className="text-muted">—</span>
                      <input
                        name={`to_${t}`}
                        defaultValue={auto ? '' : w.to}
                        placeholder="ММ-ДД"
                        inputMode="numeric"
                        pattern="\d{2}-\d{2}"
                        aria-label={`${THEME_LABELS[t]}: по`}
                        className="w-24 rounded-xl border border-line bg-raised px-3 py-2 tabular-nums focus:border-accent focus:outline-none"
                      />
                      {t === 'easter' && (
                        <label className="flex items-center gap-2 text-muted">
                          <input type="checkbox" name="easter_auto" defaultChecked={auto} className="h-4 w-4 accent-accent" />
                          Авто ({String(easter.day).padStart(2, '0')}.{String(easter.month).padStart(2, '0')} −3/+7 дн.)
                        </label>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted">Период может переходить через Новый год: 12-15 — 01-10. Если периоды пересекаются, действует верхний.</p>
          </fieldset>
        </UiActionForm>
      </UiCard>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Маскот</h2>
        <p className="text-sm text-muted">
          Персонаж на главной Mini App и сайта. PNG с прозрачным фоном, до 5 МБ. «Обычная» — для всех тем, где своего маскота нет. Используйте картинки, на которые у вас есть права.
        </p>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {THEMES.map((t) => {
            const url = s.mascotUrls[t] ?? null;
            return (
              <li key={t}>
                <UiCard className="space-y-3">
                  <p className="flex items-center gap-2 font-semibold">
                    <Swatch theme={t} /> {THEME_LABELS[t]}
                  </p>
                  <div data-theme={t} className="relative grid h-40 place-items-center overflow-hidden rounded-2xl border border-line bg-[radial-gradient(circle_at_50%_80%,rgb(var(--nm-accent)/0.35),transparent_65%)]">
                    {url ? <img src={url} alt={`Маскот: ${THEME_LABELS[t]}`} className="max-h-36 object-contain" /> : <span className="text-sm text-muted">{t === 'default' ? 'Не загружен' : 'Как в «Обычной»'}</span>}
                  </div>
                  <UiActionForm action={setMascotAction} submitLabel={url ? 'Заменить' : 'Загрузить'} resetOnSuccess className="space-y-3">
                    <input type="hidden" name="theme" value={t} />
                    <input
                      name="file"
                      type="file"
                      required
                      accept="image/png,image/webp"
                      aria-label={`Файл маскота: ${THEME_LABELS[t]}`}
                      className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white"
                    />
                  </UiActionForm>
                  {url && (
                    <UiActionForm action={setMascotAction} submitLabel="Убрать" variant="ghost" confirmLabel="Да, убрать маскота" className="">
                      <input type="hidden" name="theme" value={t} />
                      <input type="hidden" name="remove" value="1" />
                    </UiActionForm>
                  )}
                </UiCard>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
