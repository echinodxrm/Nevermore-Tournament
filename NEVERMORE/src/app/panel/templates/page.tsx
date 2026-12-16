import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiInput } from '@/components/ui/UiInput';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listFonts, listTemplates } from '@/features/templates/templates.service';
import { createGridTemplateAction, createPresetTemplateAction, deleteFontAction, uploadFontAction } from '@/features/templates/templates.actions';
import { PRESET_LABELS } from '@/features/templates/table-renderer';
import { PRESET_IDS } from '@/features/templates/table-template.schema';
import { formatShortDate } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function TemplatesPage({ searchParams }: { searchParams: { deleted?: string } }) {
  const user = await requirePagePermission('tournament.create', '/panel/templates');
  const [templates, fonts] = await Promise.all([listTemplates(user), listFonts(user)]);

  return (
    <div className="space-y-6">
      <UiPageHeader
        eyebrow="Библиотека"
        title="Шаблоны таблиц"
        hint="Картинки итогов для Telegram и соцсетей. Свой дизайн: загрузите картинку с нарисованной таблицей и разметьте, куда вписывать данные. Готовый шаблон: фон и сетку рисуем мы, вы меняете тексты и цвет."
      />
      {searchParams.deleted && (
        <p role="status" className="rounded-card border border-ok/30 bg-ok/10 p-4 text-sm text-ok">
          Шаблон удалён.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <section className="space-y-3">
          {templates.length === 0 ? (
            <StateEmpty title="Шаблонов пока нет" hint="Создайте первый справа: свой дизайн или готовый шаблон." />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {templates.map((t) => (
                <li key={t.id}>
                  <Link href={`/panel/templates/${t.id}`} className="block space-y-2 rounded-card border border-line bg-card p-4 transition-colors hover:border-accent/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold">{t.title}</span>
                      <UiBadge tone={t.mode === 'grid' ? 'hi' : 'muted'}>{t.mode === 'grid' ? 'Свой дизайн' : 'Готовый'}</UiBadge>
                    </div>
                    <div className="text-sm text-muted">
                      {t.width}×{t.height} · {t.rows} строк · {formatShortDate(t.updatedAt)}
                      {t.ownerName ? ` · ${t.ownerName}` : ''}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-4">
          <UiCard className="space-y-3 p-5">
            <h2 className="font-bold">Свой дизайн</h2>
            <p className="text-sm text-muted">Картинка, где таблица уже нарисована: рамки, пустые строки, заголовки. Мы впишем места, логотипы, названия и очки в ваши ячейки.</p>
            <UiActionForm action={createGridTemplateAction} submitLabel="Загрузить и разметить" pendingText="Загружаем…" fieldLabels={{ title: 'Название' }}>
              <UiInput id="grid-title" label="Название шаблона" name="title" maxLength={60} placeholder="Diamonds — итоги" required />
              <label className="block text-sm">
                <span className="mb-1.5 block font-medium">Картинка (PNG, JPG, WEBP до 10 МБ)</span>
                <input
                  name="file"
                  type="file"
                  required
                  accept="image/png,image/jpeg,image/webp"
                  className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white"
                />
              </label>
              <p className="text-xs text-muted">Лучше в том же размере, в каком будете публиковать (например, 1080×1350). Метаданные удаляются.</p>
            </UiActionForm>
          </UiCard>

          <UiCard className="space-y-3 p-5">
            <h2 className="font-bold">Готовый шаблон</h2>
            <UiActionForm action={createPresetTemplateAction} submitLabel="Создать" fieldLabels={{ title: 'Название', accent: 'Цвет', rows: 'Строк' }}>
              <UiInput id="preset-title" label="Название шаблона" name="title" maxLength={60} defaultValue="Итоги группы" required />
              <UiSelect id="preset-style" label="Стиль" name="preset" options={PRESET_IDS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
              <div className="grid grid-cols-2 gap-3">
                <UiInput id="preset-accent" label="Акцент" name="accent" type="color" defaultValue="#E50F18" className="[&_input]:p-1" />
                <UiInput id="preset-rows" label="Строк" name="rows" type="number" min={8} max={20} defaultValue={16} />
              </div>
            </UiActionForm>
          </UiCard>

          <UiCard className="space-y-3 p-5">
            <h2 className="font-bold">Шрифты</h2>
            <p className="text-sm text-muted">
              Встроенный — Inter. Свой: статичный TTF или OTF с кириллицей (по файлу на начертание: Bold, Black). Мы проверяем файл и отклоняем шрифты без кириллицы — иначе вместо букв будут квадраты.
            </p>
            {fonts.length > 0 && (
              <ul className="space-y-2">
                {fonts.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">{f.label}</span>
                    <span className="text-xs text-muted">{Math.round(f.bytes / 1024)} КБ</span>
                    <UiActionForm action={deleteFontAction} submitLabel="Удалить" variant="subtle" confirmLabel="Удалить шрифт" className="ml-auto">
                      <input type="hidden" name="id" value={f.id} />
                    </UiActionForm>
                  </li>
                ))}
              </ul>
            )}
            <UiActionForm action={uploadFontAction} submitLabel="Загрузить шрифт" pendingText="Проверяем…" variant="ghost" resetOnSuccess>
              <label className="block text-sm">
                <span className="sr-only">Файл шрифта</span>
                <input
                  name="file"
                  type="file"
                  required
                  accept=".ttf,.otf,font/ttf,font/otf"
                  className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white"
                />
              </label>
              <UiInput id="font-label" label="Подпись (необязательно)" name="label" maxLength={80} placeholder="Gilroy Black" />
            </UiActionForm>
          </UiCard>
        </aside>
      </div>
    </div>
  );
}
