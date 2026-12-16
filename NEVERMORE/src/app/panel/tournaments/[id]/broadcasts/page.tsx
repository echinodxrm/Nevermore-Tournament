import { UiCard } from '@/components/ui/UiCard';
import { BroadcastComposer } from '@/components/panel/broadcasts/BroadcastComposer';
import { BroadcastHistory } from '@/components/panel/broadcasts/BroadcastHistory';
import { loadOr404, requirePageUser, toActor } from '@/features/auth/auth.guards';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { canInTournament } from '@/features/roles/permissions.policy';
import { listBroadcasts } from '@/features/broadcasts/broadcast.service';
import { BROADCAST_LIMITS } from '@/features/broadcasts/broadcast.helpers';
import { getDb, unwrap } from '@/lib/database.client';

export const dynamic = 'force-dynamic';

export default async function TournamentBroadcastsPage({ params }: { params: { id: string } }) {
  const user = await requirePageUser(`/panel/tournaments/${params.id}/broadcasts`);
  const { access, history, scopes } = await loadOr404(async () => {
    const access = await requireTournamentAccess(user, params.id, 'tournament.view');
    const [history, stagesRes, groupsRes, tRes] = await Promise.all([
      listBroadcasts(user, params.id),
      getDb().from('stages').select('id, name, position').eq('tournament_id', params.id).order('position'),
      getDb().from('groups').select('id, name, position, stages(name, position)').eq('tournament_id', params.id).order('position').limit(200),
      getDb().from('tournaments').select('title').eq('id', params.id).single(),
    ]);
    const stages = unwrap(stagesRes, 'broadcast.stages') as Array<{ id: string; name: string }>;
    const groups = (unwrap(groupsRes, 'broadcast.groups') as unknown as Array<{ id: string; name: string; stages: { name: string; position: number } | null }>).sort(
      (a, b) => (a.stages?.position ?? 0) - (b.stages?.position ?? 0),
    );
    const title = (unwrap(tRes, 'broadcast.title') as { title: string }).title;
    return {
      access,
      history,
      scopes: { title, stages: stages.map((s) => ({ id: s.id, label: s.name })), groups: groups.map((g) => ({ id: g.id, label: `${g.stages?.name ?? ''} · ${g.name}` })) },
    };
  });
  const canSend = canInTournament(toActor(user), 'telegram.broadcast', access.context);
  const limits = BROADCAST_LIMITS.organizer;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <UiCard as="section" className="space-y-4 p-5">
          <h2 className="text-lg font-bold">Рассылка капитанам</h2>
          {canSend ? (
            <BroadcastComposer tournamentId={params.id} stages={scopes.stages} groups={scopes.groups} title={scopes.title} />
          ) : (
            <p className="text-sm text-muted">Рассылки отправляет организатор турнира.</p>
          )}
        </UiCard>
        <UiCard as="section" className="space-y-3 p-5">
          <h2 className="text-lg font-bold">Журнал рассылок</h2>
          <BroadcastHistory items={history} />
        </UiCard>
      </div>
      <aside>
        <UiCard className="space-y-2 p-5 text-sm text-muted">
          <h2 className="font-bold text-white">Правила</h2>
          <p>Получают капитаны команд из слотов, у которых в библиотеке указан Telegram и которые хотя бы раз нажали /start в боте.</p>
          <p>Отключить рассылки можно кнопкой под сообщением или в профиле приложения — такие капитаны не считаются.</p>
          <p>
            Лимиты: до {limits.perBroadcast} получателей за раз, {limits.broadcastsPerDay} рассылок и {limits.perDay} сообщений в сутки. Нужна активная подписка.
          </p>
          <p>Приглашения на регистрацию и ID лобби приходят отдельно и от этих настроек не зависят.</p>
        </UiCard>
      </aside>
    </div>
  );
}
