import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { StateEmpty } from '@/components/states/StateEmpty';
import { StandingsTable } from '@/components/public/StandingsTable';
import { forecastStage } from '@/features/results/stage-forecast.calculator';
import { ResultsImageCard } from '@/components/panel/templates/ResultsImageCard';
import { getResultsImagePanel } from '@/features/templates/results-image.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { canInTournament } from '@/features/roles/permissions.policy';
import { toActor } from '@/features/auth/auth.guards';
import { GameResultsEditor } from '@/components/panel/results/GameResultsEditor';
import { ManualTiebreakEditor } from '@/components/panel/results/ManualTiebreakEditor';
import { loadOr404, requirePageUser } from '@/features/auth/auth.guards';
import { getResultsBoard } from '@/features/results/results.service';
import { getOcrAvailability } from '@/features/import/results-import.service';
import { listGroupDisputes } from '@/features/disputes/disputes.service';
import { DisputeItem } from '@/components/panel/disputes/DisputeItem';
import { publishGameAction, rollbackResultsAction } from '@/features/results/results.actions';
import { describePlacementPoints, describeTiebreakOrder } from '@/features/results/points.config';
import { formatDateTime, formatGroupStart, formatPoints } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

export default async function ResultsPage({ params, searchParams }: { params: { id: string; groupId: string }; searchParams: { game?: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/groups/${params.groupId}/results`);
  const board = await loadOr404(() => getResultsBoard(user, params.id, params.groupId));
  const ocr = board.canEdit ? await getOcrAvailability(user, params.id) : { configured: false, used: 0, limit: 0 };
  const [disputes, access] = await Promise.all([listGroupDisputes(user, params.id, params.groupId), requireTournamentAccess(user, params.id, 'tournament.view')]);
  const canReview = canInTournament(toActor(user), 'disputes.review', access.context);
  const base = `/panel/tournaments/${params.id}/groups/${params.groupId}/results`;
  const played = board.games.filter((g) => g.resultsRevision > 0).length;
  const forecast = forecastStage(board.standings.rows, played, board.games.length);
  const projectedById = new Map((forecast && !forecast.final ? forecast.rows : []).map((f) => [f.teamId, f.projected]));
  const imagePanel = board.canEdit && searchParams.game === 'summary' ? await getResultsImagePanel(user, params.id) : null;
  const canSendImage = imagePanel ? canInTournament(toActor(user), 'telegram.publish', (await requireTournamentAccess(user, params.id, 'tournament.view')).context) : false;
  const firstUnsaved = board.games.find((g) => g.resultsRevision === 0)?.gameNumber ?? board.games[0]?.gameNumber ?? null;
  const tab = searchParams.game === 'summary' ? 'summary' : Number(searchParams.game) || firstUnsaved;
  const game = tab === 'summary' ? null : (board.games.find((g) => g.gameNumber === tab) ?? null);
  const teamById = new Map(board.teams.map((t) => [t.id, t]));
  const requiredTeamIds = board.teams.filter((t) => t.slotNumber !== null).map((t) => t.id);
  const src = board.standingsSource;

  return (
    <div className="space-y-6">
      <Link href={`/panel/tournaments/${params.id}/groups/${params.groupId}`} className="text-sm text-muted hover:text-white">
        ← {board.stage.name} · {board.group.name}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="nm-section-title">Результаты</div>
          <h2 className="text-2xl font-black tracking-tight">
            {board.stage.name} · {board.group.name}
          </h2>
        </div>
        <UiBadge tone={src.provisional ? 'warn' : 'ok'}>{src.provisional ? 'Очки по текущим настройкам' : 'Очки по снимку стадии'}</UiBadge>
      </div>

      {board.games.length === 0 ? (
        <StateEmpty title="В группе нет игр" hint="Задайте «Игр в каждой группе» в настройках стадии — игры появятся автоматически." />
      ) : (
        <>
          <nav aria-label="Игры группы" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
            {board.games.map((g) => (
              <Link
                key={g.id}
                href={`${base}?game=${g.gameNumber}`}
                aria-current={tab === g.gameNumber ? 'page' : undefined}
                className={`min-h-11 shrink-0 rounded-2xl px-4 py-2.5 text-sm font-bold ${tab === g.gameNumber ? 'bg-accent text-white' : 'border border-line text-muted hover:text-white'}`}
              >
                {g.gameNumber} GAME
                {g.resultsRevision > 0 && <span className={`ml-1.5 ${g.finalizedRevision === g.resultsRevision ? 'text-ok' : 'text-warn'}`}>●</span>}
              </Link>
            ))}
            <Link
              href={`${base}?game=summary`}
              aria-current={tab === 'summary' ? 'page' : undefined}
              className={`min-h-11 shrink-0 rounded-2xl px-4 py-2.5 text-sm font-bold ${tab === 'summary' ? 'bg-accent text-white' : 'border border-line text-muted hover:text-white'}`}
            >
              Итоги
            </Link>
          </nav>
          <p className="text-xs text-muted">● зелёный — опубликовано на сайте, жёлтый — сохранено, но не опубликовано (или есть неопубликованные правки).</p>
        </>
      )}

      {game && (
        <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
          <UiCard as="section" className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold">Матч {game.gameNumber}</h3>
              <span className="text-sm text-muted">{formatGroupStart(game.startsAt)}</span>
              {game.mapName && <UiBadge tone="hi">{game.mapName}</UiBadge>}
              <span className="ml-auto text-xs text-muted">{game.resultsRevision === 0 ? 'Ещё не сохранено' : `Ревизия ${game.resultsRevision}`}</span>
            </div>
            {board.teams.length === 0 ? (
              <p className="text-sm text-muted">В группе нет команд. Впишите команды в слоты, затем вводите результаты.</p>
            ) : (
              <GameResultsEditor
                key={game.id}
                tournamentId={params.id}
                groupId={params.groupId}
                matchId={game.id}
                gameNumber={game.gameNumber}
                revision={game.resultsRevision}
                canEdit={board.canEdit}
                ocr={ocr}
                maxTeamKills={board.maxTeamKills}
                requiredTeamIds={requiredTeamIds}
                placementPoints={src.config.placementPoints}
                killPoints={src.config.killPoints}
                initialNote={game.note ?? ''}
                teams={board.teams
                  .filter((t) => t.slotNumber !== null || game.rows.some((r) => r.teamId === t.id))
                  .map((t) => ({ id: t.id, name: t.name, tag: t.tag, logoUrl: t.logoUrl, former: t.slotNumber === null }))}
                initialRows={board.teams
                  .filter((t) => t.slotNumber !== null || game.rows.some((r) => r.teamId === t.id))
                  .map((t) => {
                    const r = game.rows.find((x) => x.teamId === t.id);
                    return { teamId: t.id, place: r?.place ?? null, kills: r ? r.kills : null, absent: r?.absent ?? false };
                  })
                  .sort((a, b) => (a.absent === b.absent ? (Number(a.place) || 999) - (Number(b.place) || 999) : a.absent ? 1 : -1))}
              />
            )}
          </UiCard>

          <div className="space-y-6">
            <UiCard as="section" className="space-y-3 p-5">
              <h3 className="font-bold">Публикация</h3>
              {game.resultsRevision === 0 ? (
                <p className="text-sm text-muted">Сохраните результаты — затем опубликуйте игру, чтобы она попала в таблицу на сайте.</p>
              ) : (
                <>
                  <p className="text-sm text-muted">
                    {game.finalizedRevision === null
                      ? 'Зрители эту игру не видят.'
                      : game.finalizedRevision === game.resultsRevision
                        ? `На сайте ревизия ${game.finalizedRevision}${game.finalizedAt ? ` (${formatDateTime(game.finalizedAt)})` : ''}.`
                        : `На сайте старая ревизия ${game.finalizedRevision}. Есть правки (ревизия ${game.resultsRevision}) — опубликуйте исправление.`}
                  </p>
                  {board.canEdit && game.finalizedRevision !== game.resultsRevision && (
                    <UiActionForm action={publishGameAction} submitLabel={game.finalizedRevision === null ? 'Опубликовать игру' : 'Опубликовать исправление'} className="space-y-2" submitClassName="w-full">
                      <input type="hidden" name="tournamentId" value={params.id} />
                      <input type="hidden" name="groupId" value={params.groupId} />
                      <input type="hidden" name="matchId" value={game.id} />
                      <input type="hidden" name="publish" value="true" />
                      <input type="hidden" name="revision" value={game.resultsRevision} />
                    </UiActionForm>
                  )}
                  {board.canEdit && game.finalizedRevision !== null && (
                    <UiActionForm action={publishGameAction} submitLabel="Снять с публикации" variant="ghost" confirmLabel="Скрыть игру с сайта" className="space-y-2" submitClassName="w-full">
                      <input type="hidden" name="tournamentId" value={params.id} />
                      <input type="hidden" name="groupId" value={params.groupId} />
                      <input type="hidden" name="matchId" value={game.id} />
                      <input type="hidden" name="publish" value="false" />
                      <input type="hidden" name="revision" value={game.resultsRevision} />
                    </UiActionForm>
                  )}
                </>
              )}
              <p className="text-xs text-muted">Автопост итогов в Telegram и Discord настраивается во вкладке турнира «Telegram».</p>
            </UiCard>

            {disputes.some((d) => d.matchId === game.id) && (
              <UiCard as="section" className="space-y-3 p-5">
                <h3 className="font-bold">Жалобы по игре</h3>
                <ul className="divide-y divide-line/60 overflow-hidden rounded-2xl border border-line">
                  {disputes
                    .filter((d) => d.matchId === game.id)
                    .map((d) => (
                      <DisputeItem key={d.id} tournamentId={params.id} dispute={d} canReview={canReview} compact />
                    ))}
                </ul>
              </UiCard>
            )}

            <UiCard as="section" className="space-y-3 p-5">
              <h3 className="font-bold">История правок</h3>
              {(board.revisions[game.id] ?? []).length === 0 ? (
                <p className="text-sm text-muted">Правок ещё не было.</p>
              ) : (
                <ol className="space-y-3">
                  {(board.revisions[game.id] ?? []).map((rv) => (
                    <li key={rv.revision} className="space-y-1.5 rounded-2xl border border-line bg-bg/40 p-3">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-bold">Ревизия {rv.revision}</span>
                        {rv.revision === game.resultsRevision && <UiBadge tone="ok">текущая</UiBadge>}
                        {rv.revision === game.finalizedRevision && <UiBadge tone="hi">на сайте</UiBadge>}
                        {rv.kind === 'rollback' && <UiBadge tone="warn">откат к {rv.rolledBackTo}</UiBadge>}
                        {rv.afterFinal && <UiBadge tone="warn">после публикации</UiBadge>}
                      </div>
                      <div className="text-xs text-muted">
                        {formatDateTime(rv.createdAt)} · {rv.author ?? 'аккаунт удалён'}
                        {rv.note ? ` · ${rv.note}` : ''}
                      </div>
                      {board.canEdit && rv.revision !== game.resultsRevision && (
                        <UiActionForm action={rollbackResultsAction} submitLabel="Откатить к этой ревизии" variant="subtle" confirmLabel="Откатить" className="" submitClassName="text-xs">
                          <input type="hidden" name="tournamentId" value={params.id} />
                          <input type="hidden" name="groupId" value={params.groupId} />
                          <input type="hidden" name="matchId" value={game.id} />
                          <input type="hidden" name="revision" value={rv.revision} />
                          <input type="hidden" name="expectedRevision" value={game.resultsRevision} />
                        </UiActionForm>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </UiCard>
          </div>
        </div>
      )}

      {tab === 'summary' && (
        <section className="space-y-4">
          <div className="space-y-1 text-xs text-muted">
            <p>
              Очки: {describePlacementPoints(src.config.placementPoints)} · килл = {formatPoints(src.config.killPoints)}. Источник: {src.sourceLabel}
              {src.snapshotAt ? ` (снимок ${formatDateTime(src.snapshotAt)})` : ' — снимок будет сделан при старте стадии'}.
            </p>
            <p>Тай-брейки: {describeTiebreakOrder(src.config.tiebreakOrder)}.</p>
            <p>В панели таблица считается по всем сохранённым играм; на сайте — только по опубликованным.</p>
            <p>
              Набрано сейчас: {played} из {board.games.length} игр{forecast && !forecast.final ? ' · «Прогноз» — темп команды × оставшиеся игры, сглаженный к среднему группы' : ''}.
            </p>
          </div>
          {board.standings.rows.length === 0 ? (
            <StateEmpty title="Таблица пуста" hint="Впишите команды в группу и сохраните результаты хотя бы одной игры." />
          ) : (
            <StandingsTable
              caption={`Итоги группы ${board.group.name}`}
              showTies
              rows={board.standings.rows.map((r) => {
                const t = teamById.get(r.teamId);
                return {
                  key: r.teamId,
                  rank: r.rank,
                  team: { name: t?.name ?? '—', tag: t?.tag ?? '?', logoUrl: t?.logoUrl ?? null, href: `/panel/teams/${r.teamId}` },
                  games: r.games,
                  wwcd: r.wwcd,
                  placementPoints: r.placementPoints,
                  elimPoints: r.elimPoints,
                  kills: r.kills,
                  total: r.total,
                  tieUnresolved: r.tieUnresolved,
                  former: t?.slotNumber === null,
                  projected: projectedById.get(r.teamId) ?? null,
                };
              })}
            />
          )}
          {imagePanel && board.standings.rows.length > 0 && (
            <UiCard as="section" className="space-y-3 p-5">
              <h2 className="text-lg font-bold">Картинка итогов</h2>
              <ResultsImageCard
                tournamentId={params.id}
                groupId={params.groupId}
                templates={imagePanel.templates.map((t) => ({ id: t.id, title: t.title, rows: t.rows }))}
                defaultTemplateId={imagePanel.defaultTemplateId}
                bindings={imagePanel.bindings}
                canSend={canSendImage}
              />
            </UiCard>
          )}
          {board.canEdit && (board.standings.hasUnresolvedTies || board.group.manualOrder.length > 0) && src.config.tiebreakOrder.includes('manual') && (
            <ManualTiebreakEditor
              key={`${board.standings.tieGroups.map((g) => g.join(',')).join('|')}:${board.group.manualOrder.join(',')}`}
              tournamentId={params.id}
              groupId={params.groupId}
              currentOrder={board.group.manualOrder}
              tiedGroups={board.standings.tieGroups.map((g) =>
                g.map((id) => {
                  const t = teamById.get(id);
                  const r = board.standings.rows.find((x) => x.teamId === id);
                  return { id, label: `#${r?.rank ?? '?'} [${t?.tag ?? '?'}] ${t?.name ?? ''} — ${formatPoints(r?.total ?? 0)}` };
                }),
              )}
            />
          )}
          {board.standings.hasUnresolvedTies && !src.config.tiebreakOrder.includes('manual') && (
            <p className="rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
              Есть полные ничьи. Добавьте критерий «решение судьи» в тай-брейки турнира (раздел «Очки»), чтобы судья мог расставить порядок.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
