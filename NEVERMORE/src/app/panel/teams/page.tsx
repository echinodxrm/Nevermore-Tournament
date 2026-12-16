import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { uiButtonClass } from '@/components/ui/UiButton';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { PanelTournamentsSubnav } from '@/components/layout/PanelTournamentsSubnav';
import { TeamFields } from '@/components/panel/TeamFields';
import { requirePageUser, toActor } from '@/features/auth/auth.guards';
import { listTeams } from '@/features/teams/teams.service';
import { createTeamAction } from '@/features/teams/teams.actions';
import { teamListQuerySchema } from '@/features/teams/teams.schemas';
import { can } from '@/features/roles/permissions.policy';

export const dynamic = 'force-dynamic';

export default async function PanelTeamsPage({ searchParams }: { searchParams: { q?: string; page?: string; deleted?: string } }) {
  const user = await requirePageUser('/panel/teams');
  const query = teamListQuerySchema.safeParse({ q: searchParams.q, page: searchParams.page });
  const params = query.success ? query.data : { q: '', page: 1 };
  const { items, total, page, pageSize } = await listTeams(user, params);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const canCreate = can(toActor(user), 'team_library.edit');
  const pageHref = (p: number) => `/panel/teams?${new URLSearchParams({ ...(params.q ? { q: params.q } : {}), page: String(p) }).toString()}`;

  return (
    <div className="space-y-6">
      <PanelTournamentsSubnav />
      <UiPageHeader
        title="Команды"
        hint="Общая библиотека платформы: одна карточка команды на все турниры. Контакты капитанов видят только владелец платформы и организатор турнира, где играет команда."
        actions={
          canCreate ? (
            <a href="#create" className={uiButtonClass('primary')}>
              Новая команда
            </a>
          ) : undefined
        }
      />
      {searchParams.deleted && (
        <p role="status" className="rounded-card border border-ok/30 bg-ok/10 p-4 text-sm text-ok">
          Карточка команды удалена.
        </p>
      )}
      <form role="search" className="flex gap-2" action="/panel/teams">
        <label htmlFor="team-q" className="sr-only">
          Поиск по названию, тегу или алиасу
        </label>
        <input
          id="team-q"
          name="q"
          defaultValue={params.q}
          maxLength={48}
          placeholder="Название, тег или алиас"
          className="min-h-11 flex-1 rounded-2xl border border-line bg-bg/60 px-4 text-sm outline-none focus:border-accent"
        />
        <button type="submit" className={uiButtonClass('ghost')}>
          Найти
        </button>
      </form>

      {items.length === 0 ? (
        <StateEmpty
          title={params.q ? 'Ничего не найдено' : 'Библиотека пуста'}
          hint={params.q ? 'Проверьте написание или добавьте команду.' : 'Добавьте первую команду формой ниже или прямо из слота группы кнопкой «Вписать».'}
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {items.map((t) => (
            <li key={t.id}>
              <Link href={`/panel/teams/${t.id}`} className="flex items-center gap-3 rounded-card border border-line bg-card p-3 transition hover:border-accent/60">
                <TeamAvatar tag={t.tag} logoUrl={t.logoUrl} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">
                    <span className="text-hi">[{t.tag}]</span> {t.name}
                  </div>
                  <div className="truncate text-xs text-muted">{t.aliases.length > 0 ? `Алиасы: ${t.aliases.join(', ')}` : 'Без алиасов'}</div>
                </div>
                {!t.logoUrl && <span className="text-xs text-warn">нет логотипа</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!params.q && pages > 1 && (
        <nav aria-label="Страницы" className="flex items-center justify-center gap-2">
          {page > 1 && (
            <Link href={pageHref(page - 1)} className={uiButtonClass('ghost')}>
              ← Назад
            </Link>
          )}
          <span className="text-sm text-muted">
            {page} из {pages}
          </span>
          {page < pages && (
            <Link href={pageHref(page + 1)} className={uiButtonClass('ghost')}>
              Дальше →
            </Link>
          )}
        </nav>
      )}

      {canCreate && (
        <UiCard as="section" className="space-y-4 p-6">
          <h2 id="create" className="scroll-mt-24 text-lg font-bold">
            Новая команда
          </h2>
          <UiActionForm action={createTeamAction} submitLabel="Добавить в библиотеку" pendingText="Проверяем дубли…" fieldLabels={{ name: 'Название', tag: 'Тег', aliases: 'Алиасы', note: 'Заметка' }}>
            <TeamFields idPrefix="new-team" />
          </UiActionForm>
        </UiCard>
      )}
    </div>
  );
}
