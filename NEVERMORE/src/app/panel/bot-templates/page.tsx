import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { requirePagePermission } from '@/features/auth/auth.guards';
import { listMyBotTemplates } from '@/features/bot-templates/bot-templates.service';
import { resetBotTemplateAction } from '@/features/bot-templates/bot-templates.actions';
import { BOT_TEMPLATE_INFO, BOT_TEMPLATE_KINDS, countPremiumEmoji, templatePreview } from '@/features/bot-templates/bot-templates.helpers';
import { getServerEnv } from '@/config/env.config';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function BotTemplatesPage() {
  const user = await requirePagePermission('tournament.create', '/panel/bot-templates');
  const mine = new Map((await listMyBotTemplates(user)).map((t) => [t.kind, t]));
  const bot = getServerEnv().TELEGRAM_BOT_USERNAME;
  return (
    <div className="space-y-6">
      <UiPageHeader
        title="Шаблоны бота"
        hint={`Свой вид тимлиста, ID и пароля, ответа на регистрацию — с премиум-эмодзи. Напишите @${bot} в личку команду из карточки и следующим сообщением пришлите образец: жирный, цитаты, ссылки и премиум-эмодзи сохранятся. Шаблоны действуют во всех ваших турнирах.`}
      />
      <UiCard className="space-y-1 border-gold/30 p-4 text-sm text-muted">
        <p>
          <span className="text-gold">★ Премиум-эмодзи</span> бот показывает, если у владельца бота есть Telegram Premium. Без него вместо них будут обычные эмодзи — текст не сломается.
        </p>
      </UiCard>
      <ul className="grid gap-4 lg:grid-cols-2">
        {BOT_TEMPLATE_KINDS.map((kind) => {
          const info = BOT_TEMPLATE_INFO[kind];
          const own = mine.get(kind);
          const premium = own ? countPremiumEmoji(own.html) : 0;
          return (
            <li key={kind}>
              <UiCard as="section" className="flex h-full flex-col gap-3 p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold">{info.title}</h2>
                  <UiBadge tone={own ? 'ok' : 'muted'}>{own ? 'Свой' : 'Стандартный'}</UiBadge>
                  {premium > 0 && <UiBadge tone="hi">★ {premium}</UiBadge>}
                </div>
                <p className="text-sm text-muted">{info.hint}</p>
                <pre className="min-h-[5rem] overflow-x-auto whitespace-pre-wrap rounded-xl border border-dashed border-line bg-bg/60 p-3 text-sm text-hi">{own ? templatePreview(own.html) : info.example}</pre>
                <div className="flex flex-wrap gap-1.5">
                  {info.fields.map((f) => (
                    <code key={f} className="rounded-lg bg-bg/60 px-1.5 py-0.5 text-xs text-accent-text">
                      {f}
                    </code>
                  ))}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
                  <code className="rounded-lg border border-line px-2 py-1 text-sm">{info.command}</code>
                  {own && <span className="text-xs text-muted">изменён {formatDateTime(own.updatedAt)}</span>}
                  {own && (
                    <UiActionForm action={resetBotTemplateAction} submitLabel="Сбросить" variant="subtle" confirmLabel="Сбросить шаблон" className="ml-auto">
                      <input type="hidden" name="kind" value={kind} />
                    </UiActionForm>
                  )}
                </div>
              </UiCard>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
