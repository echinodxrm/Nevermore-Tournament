import { UiCard } from '@/components/ui/UiCard';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { connectTopicAction, setTeamlistFieldsAction } from '@/features/telegram/telegram.actions';
import type { ConnectableChats } from '@/features/telegram/telegram-known.service';

/**
 * Привязка темы без команд в чате: чат и тема из списка тех, что видел бот, + что публиковать.
 * Пруфы по-прежнему настраиваются в теме (/proof): там нужны каналы и права бота в них.
 */
export function ConnectTopicCard({
  tournamentId,
  chats,
  groups,
  bot,
}: {
  tournamentId: string;
  chats: ConnectableChats;
  groups: Array<{ id: string; label: string }>;
  bot: string;
}) {
  return (
    <UiCard as="section" className="space-y-4 p-5">
      <h2 className="text-lg font-bold">Подключить тему</h2>
      {!chats.linked ? (
        <p className="text-sm text-muted">Привяжите Telegram в профиле — тогда здесь появятся чаты, где вы и бот администраторы.</p>
      ) : chats.topics.length === 0 ? (
        <p className="text-sm text-muted">
          Бот пока не видит ваших чатов. Добавьте <span className="text-hi">@{bot}</span> администратором в чат турнира. Тема появится в списке после любого сообщения в ней.
        </p>
      ) : (
        <UiActionForm action={connectTopicAction} submitLabel="Подключить" pendingText="Подключаем…" fieldLabels={{ topic: 'Тема', purpose: 'Что публиковать', groupId: 'Группа' }}>
          <input type="hidden" name="tournamentId" value={tournamentId} />
          <UiSelect label="Чат и тема" name="topic" options={chats.topics.map((t) => ({ value: t.value, label: t.label }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <UiSelect
              label="Что публиковать"
              name="purpose"
              options={[
                { value: 'teamlist', label: 'Список команд группы' },
                { value: 'lobby', label: 'ID и пароль группы' },
                { value: 'results', label: 'Итоги игр турнира' },
              ]}
            />
            <UiSelect label="Группа" name="groupId" options={[{ value: '', label: 'Весь турнир (для итогов)' }, ...groups.map((g) => ({ value: g.id, label: g.label }))]} />
          </div>
          <p className="text-xs text-muted">Нет нужной темы? Напишите в ней любое сообщение и обновите страницу. Пруфы подключаются командой /proof в самой теме.</p>
        </UiActionForm>
      )}
    </UiCard>
  );
}

export function TeamlistFormatCard({ tournamentId, fields }: { tournamentId: string; fields: 'name' | 'name_tag' | 'name_tag_captain' }) {
  const sample: Record<typeof fields, string> = {
    name: '04. HyperPower ⭐ ✓',
    name_tag: '04. HyperPower | HP ⭐ ✓',
    name_tag_captain: '04. HyperPower | HP | @iamx_o ⭐ ✓',
  };
  return (
    <UiCard as="section" className="space-y-3 p-5">
      <h2 className="text-lg font-bold">Строка в списке команд</h2>
      <UiActionForm action={setTeamlistFieldsAction} submitLabel="Сохранить" variant="ghost">
        <input type="hidden" name="tournamentId" value={tournamentId} />
        <UiSelect
          label="Показывать"
          name="fields"
          defaultValue={fields}
          options={[
            { value: 'name', label: 'Только название' },
            { value: 'name_tag', label: 'Название + тег' },
            { value: 'name_tag_captain', label: 'Название + тег + капитан' },
          ]}
        />
      </UiActionForm>
      <pre className="overflow-x-auto rounded-xl border border-dashed border-line bg-bg/60 p-3 text-sm text-hi">{sample[fields]}</pre>
      <p className="text-xs text-muted">Свой вид строки с премиум-эмодзи — в «Шаблонах бота»: там шаблон заменяет этот формат.</p>
    </UiCard>
  );
}
