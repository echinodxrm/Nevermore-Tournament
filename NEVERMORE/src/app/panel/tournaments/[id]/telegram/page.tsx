import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { JobStatusList } from '@/components/panel/telegram/JobStatusList';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { canInTournament } from '@/features/roles/permissions.policy';
import { listBindings, listTournamentJobs, PURPOSE_LABELS, type PanelBinding } from '@/features/telegram/telegram-bindings.service';
import { removeBindingAction, saveAutopostAction } from '@/features/telegram/telegram.actions';
import { getAutopostSettings } from '@/features/results/results-autopost.service';
import { getDiscordSettings } from '@/features/discord/discord.service';
import { DiscordCard } from '@/components/panel/discord/DiscordCard';
import { MoveGroupsCard } from '@/components/panel/telegram/MoveGroupsCard';
import { ConnectTopicCard, TeamlistFormatCard } from '@/components/panel/telegram/ConnectTopicCard';
import { getTeamlistFields, listConnectableTopics } from '@/features/telegram/telegram-known.service';
import { getDb, unwrap } from '@/lib/database.client';
import { UiCheckbox } from '@/components/ui/UiCheckbox';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiInput } from '@/components/ui/UiInput';
import { getServerEnv } from '@/config/env.config';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

const COMMANDS = [
  { cmd: '/teamlist', text: 'в теме, где должен висеть список команд группы. Бот спросит турнир и группу, опубликует список и будет править его на месте.' },
  { cmd: '/id', text: 'в теме для ID и паролей: привязка к группе. Потом ID задаются на сайте или прямо в теме: /id 1234567 pass — сообщение с паролем бот сразу удалит.' },
  { cmd: '/results', text: 'в теме для итогов игр. Бот спросит турнир; после публикации каждой игры туда придёт таблица (включите автопост слева).' },
  { cmd: '/proof', text: 'в теме пруфов: каналы и минимум. Затем /autoreg — засчитанные команды сами встанут в выбранную группу.' },
  { cmd: '4 Название | ТЕГ | @кеп', text: 'в теме тимлиста — вписать в слот 4; «-4» — убрать; «+v 4» / «-v 4» — VIP.' },
  { cmd: '/clear 30', text: 'удалить 30 последних сообщений темы; ответом на сообщение — всё, что после него.' },
  { cmd: '/template', text: 'в личке с ботом — свои шаблоны тимлиста, ID и регистрации с премиум-эмодзи.' },
  { cmd: '/link', text: 'в личке с ботом — привязать Telegram к аккаунту (код из профиля).' },
];

export default async function TournamentTelegramPage({ params }: { params: { id: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/telegram`);
  const { access, bindings, jobs, autopost, discord, groups, chats, teamlistFields } = await loadOr404(async () => ({
    access: await requireTournamentAccess(user, params.id, 'tournament.view'),
    bindings: await listBindings(user, params.id),
    jobs: await listTournamentJobs(user, params.id),
    autopost: await getAutopostSettings(user, params.id),
    discord: await getDiscordSettings(user, params.id),
    groups: (unwrap(await getDb().from('groups').select('id, name, position, stages(name, position)').eq('tournament_id', params.id).limit(200), 'telegram.groups') as unknown as Array<{
      id: string;
      name: string;
      position: number;
      stages: { name: string; position: number } | null;
    }>)
      .sort((a, b) => (a.stages?.position ?? 0) - (b.stages?.position ?? 0) || a.position - b.position)
      .map((g) => ({ id: g.id, label: `${g.stages?.name ?? ''} · ${g.name}` })),
    chats: await listConnectableTopics(user),
    teamlistFields: await getTeamlistFields(params.id),
  }));
  const canManage = canInTournament(toActor(user), 'telegram.publish', access.context);
  const bot = getServerEnv().TELEGRAM_BOT_USERNAME;
  const byPurpose = new Map<string, PanelBinding[]>();
  for (const b of bindings) byPurpose.set(b.purpose, [...(byPurpose.get(b.purpose) ?? []), b]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <UiCard as="section" className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Привязанные чаты и темы</h2>
            <UiBadge tone={bindings.length ? 'ok' : 'muted'}>{bindings.length}</UiBadge>
          </div>
          {bindings.length === 0 ? (
            <StateEmpty title="Пока ни одной привязки" hint={`Добавьте @${bot} в чат турнира и отправьте команду в нужной теме — инструкция справа.`} />
          ) : (
            [...byPurpose.entries()].map(([purpose, list]) => (
              <div key={purpose} className="space-y-2">
                <div className="nm-section-title">{PURPOSE_LABELS[purpose as keyof typeof PURPOSE_LABELS] ?? purpose}</div>
                <ul className="divide-y divide-line/60 rounded-2xl border border-line">
                  {list.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                      <span className="font-semibold">{b.chatTitle ?? 'Чат'}</span>
                      {b.threadId ? <span className="text-xs text-muted">тема #{b.threadId}</span> : <span className="text-xs text-muted">без темы</span>}
                      <UiBadge tone="hi">{b.groupName ?? 'Весь турнир'}</UiBadge>
                      {!b.isActive && <UiBadge tone="danger">{b.inactiveReason ?? 'Нет доступа'}</UiBadge>}
                      <span className="ml-auto text-xs text-muted">{formatDateTime(b.createdAt)}</span>
                      {canManage && (
                        <UiActionForm action={removeBindingAction} submitLabel="Отвязать" variant="subtle" confirmLabel="Отвязать тему" className="w-full sm:w-auto">
                          <input type="hidden" name="tournamentId" value={params.id} />
                          <input type="hidden" name="bindingId" value={b.id} />
                        </UiActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </UiCard>
        <UiCard as="section" className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Автопост итогов</h2>
            <UiBadge tone={autopost.enabled ? (autopost.resultsBindings ? 'ok' : 'warn') : 'muted'}>
              {autopost.enabled ? (autopost.resultsBindings ? 'Включён' : 'Нет темы') : 'Выключен'}
            </UiBadge>
          </div>
          <p className="text-sm text-muted">
            После публикации игры бот отправляет в тему «Результаты» WWCD, новые рекорды стадии и таблицу группы. Исправление уходит повторно, только если сменился победитель или рекорд — с пометкой «обновлено».
          </p>
          {autopost.resultsBindings === 0 && (
            <p className="rounded-xl border border-warn/30 bg-warn/5 p-3 text-sm text-warn">
              Темы для итогов пока нет: отправьте <code>/results</code> в нужной теме чата турнира.
            </p>
          )}
          {canManage ? (
            <UiActionForm action={saveAutopostAction} submitLabel="Сохранить" fieldLabels={{ templateId: 'Шаблон', streakTop: 'Топ-N' }}>
              <input type="hidden" name="tournamentId" value={params.id} />
              <UiCheckbox name="enabled" label="Отправлять итоги после каждой игры" defaultChecked={autopost.enabled} />
              <UiSelect
                name="templateId"
                label="Картинка таблицы"
                defaultValue={autopost.aiImage ? 'ai' : (autopost.templateId ?? '')}
                options={[
                  { value: '', label: 'Без картинки — текстом' },
                  ...(autopost.aiAvailable || autopost.aiImage ? [{ value: 'ai', label: '✦ Рисует ИИ (Claude Haiku) — SVG по данным игры' }] : []),
                  ...autopost.templates.map((t) => ({ value: t.id, label: t.title })),
                ]}
                hint="С картинкой бот пришлёт PNG и короткую подпись с лидерами. ИИ рисует таблицу в стиле NEVERMORE за 10–40 секунд; если цифры на картинке не совпали с данными, уйдёт текст. Черновики судьи в тему не попадают."
              />
              <UiInput
                label="Рекорд серии: игр подряд в топ-N"
                name="streakTop"
                type="number"
                min={1}
                max={10}
                defaultValue={autopost.streakTop}
                hint="Рекорды стадий (киллы и очки за игру, серия в топе) видны на странице турнира и в автопосте"
                className="w-40"
              />
            </UiActionForm>
          ) : (
            <p className="text-xs text-muted">Менять настройку может организатор с правом «Публикации в Telegram».</p>
          )}
        </UiCard>
        {canManage && <ConnectTopicCard tournamentId={params.id} chats={chats} groups={groups} bot={bot} />}
        {canManage && <TeamlistFormatCard tournamentId={params.id} fields={teamlistFields} />}
        {canManage && <MoveGroupsCard tournamentId={params.id} bindings={bindings} groups={groups} />}
        <DiscordCard tournamentId={params.id} settings={discord} canManage={canManage} />
        <UiCard as="section" className="space-y-3 p-5">
          <h2 className="text-lg font-bold">Что отправлял бот</h2>
          <JobStatusList jobs={jobs} />
          <p className="text-xs text-muted">
            Отправка идёт через очередь: ID и пароли — первыми, правки списков склеиваются, лимиты Telegram соблюдаются. Если подписка организатора истекла, бот ничего не отправляет.
          </p>
        </UiCard>
      </div>
      <aside className="space-y-4">
        <UiCard className="space-y-3 p-5">
          <h2 className="font-bold">Как подключить чат</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
            <li>Привяжите свой Telegram в профиле — без этого бот не примет команды.</li>
            <li>
              Добавьте <span className="text-hi">@{bot}</span> в чат администратором с правом удалять сообщения.
            </li>
            <li>В нужной теме отправьте команду:</li>
          </ol>
          <ul className="space-y-2 text-sm">
            {COMMANDS.map((c) => (
              <li key={c.cmd}>
                <code className="rounded-lg bg-bg/60 px-1.5 py-0.5 text-accent-text">{c.cmd}</code> <span className="text-muted">{c.text}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">Команды в чате принимаются только от администраторов чата с правами в этом турнире.</p>
          <p className="rounded-xl border border-line bg-bg/40 p-3 text-xs text-muted">
            В @BotFather: <span className="text-hi">/setprivacy → Disable</span>. Тогда бот видит игроков в чате (для пруфов им не нужно нажимать «Старт»), узнаёт названия тем и может чистить темы через /clear.
          </p>
        </UiCard>
      </aside>
    </div>
  );
}
