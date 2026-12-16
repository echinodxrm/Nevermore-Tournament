import 'server-only';
import { randomUUID } from 'node:crypto';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { uploadPrivateFile } from '@/lib/storage-upload.server';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { getResultsBoard } from '@/features/results/results.service';
import { enqueueBotJob, PRIORITY } from '@/features/telegram/telegram-outbox.service';
import { getTemplateForTournament, listTemplatesForTournament, type TemplateSummary } from '@/features/templates/templates.service';
import { renderTemplatePng, type RenderSource } from '@/features/templates/table-image.server';
import type { RenderRow } from '@/features/templates/table-renderer';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/** Картинка итогов группы: данные таблицы панели (все сохранённые игры) + шаблон. */

async function groupSource(user: SessionUser, tournamentId: string, groupId: string): Promise<RenderSource & { unpublishedGames: number }> {
  const board = await getResultsBoard(user, tournamentId, groupId);
  const teams = new Map(board.teams.map((t) => [t.id, t]));
  const paths = unwrap(await getDb().from('teams').select('id, logo_path').in('id', board.teams.map((t) => t.id)), 'render.logo_paths') as Array<{ id: string; logo_path: string | null }>;
  const logoPaths = new Map<string, string>();
  for (const p of paths) if (p.logo_path) logoPaths.set(p.id, p.logo_path);
  const rows: RenderRow[] = board.standings.rows
    .filter((r) => r.games > 0 || board.games.some((g) => g.resultsRevision > 0))
    .map((r) => {
      const t = teams.get(r.teamId);
      const perGame: Record<number, number | null> = {};
      for (const g of board.games) {
        const cell = r.perGame[g.gameNumber];
        perGame[g.gameNumber] = cell && !cell.absent ? cell.points : null;
      }
      return {
        rank: r.rank,
        team: t?.name ?? '—',
        tag: t?.tag ?? '?',
        logoKey: logoPaths.has(r.teamId) ? r.teamId : null,
        wwcd: r.wwcd,
        placePts: r.placementPoints,
        elimPts: r.elimPoints,
        kills: r.kills,
        total: r.total,
        games: r.games,
        perGame,
      };
    });
  const group = unwrapMaybe(await getDb().from('groups').select('starts_at').eq('id', groupId).maybeSingle(), 'render.group') as { starts_at: string | null } | null;
  const date = group?.starts_at ? new Date(group.starts_at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Moscow' }) : '';
  return {
    rows,
    logoPaths,
    texts: { title: board.tournament.title, subtitle: '', stage: board.stage.name, group: board.group.name, date },
    unpublishedGames: board.games.filter((g) => g.resultsRevision > 0 && g.finalizedRevision !== g.resultsRevision).length,
  };
}

export type ResultsImagePanel = {
  templates: TemplateSummary[];
  defaultTemplateId: string | null;
  bindings: Array<{ id: string; label: string }>;
};

export async function getResultsImagePanel(user: SessionUser, tournamentId: string): Promise<ResultsImagePanel> {
  const access = await requireTournamentAccess(user, tournamentId, 'results.edit');
  const [templates, t, bindings] = await Promise.all([
    listTemplatesForTournament(user, access.ownerId),
    getDb().from('tournaments').select('results_template_id').eq('id', tournamentId).single(),
    getDb()
      .from('tg_chat_bindings')
      .select('id, purpose, chat_title, thread_id, label')
      .eq('tournament_id', tournamentId)
      .eq('is_active', true)
      .in('purpose', ['results', 'general', 'teamlist'])
      .limit(30),
  ]);
  const tournament = unwrap(t, 'render.tournament') as { results_template_id: string | null };
  const b = unwrap(bindings, 'render.bindings') as Array<{ id: string; purpose: string; chat_title: string | null; thread_id: number | null; label: string | null }>;
  const order = { results: 0, general: 1, teamlist: 2 } as Record<string, number>;
  return {
    templates,
    defaultTemplateId: templates.some((x) => x.id === tournament.results_template_id) ? tournament.results_template_id : (templates[0]?.id ?? null),
    bindings: b
      .sort((x, y) => (order[x.purpose] ?? 9) - (order[y.purpose] ?? 9))
      .map((x) => ({ id: x.id, label: `${x.chat_title ?? 'Чат'}${x.thread_id ? ` · тема #${x.thread_id}` : ''} · ${x.purpose === 'results' ? 'результаты' : x.purpose === 'general' ? 'общая' : 'список команд'}` })),
  };
}

export async function renderResultsImage(user: SessionUser, tournamentId: string, groupId: string, templateId: string): Promise<{ png: Buffer; skippedRanks: number[]; unpublishedGames: number }> {
  const access = await requireTournamentAccess(user, tournamentId, 'results.edit');
  const template = await getTemplateForTournament(user, templateId, access.ownerId);
  const source = await groupSource(user, tournamentId, groupId);
  if (source.rows.length === 0) throw new AppError('validation', 'В группе ещё нет результатов — нечего рисовать');
  const { png, outcome } = await renderTemplatePng(template, source);
  return { png, skippedRanks: outcome.skippedRanks, unpublishedGames: source.unpublishedGames };
}

/** Отправить картинку в тему: PNG кладётся в приватное хранилище, бот берёт его по временной ссылке. */
export async function sendResultsImage(user: SessionUser, tournamentId: string, groupId: string, templateId: string, bindingId: string, meta: RequestMeta): Promise<{ skippedRanks: number[] }> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  const binding = unwrapMaybe(
    await getDb().from('tg_chat_bindings').select('id, chat_id, thread_id').eq('id', bindingId).eq('tournament_id', tournamentId).eq('is_active', true).maybeSingle(),
    'render.binding',
  ) as { id: string; chat_id: number; thread_id: number | null } | null;
  if (!binding) throw new AppError('not_found', 'Тема не найдена или бот потерял к ней доступ');
  const { png, skippedRanks } = await renderResultsImage(user, tournamentId, groupId, templateId);
  const path = `renders/${randomUUID()}.png`;
  await uploadPrivateFile(PRIVATE_BUCKET, path, png, 'image/png');
  await enqueueBotJob({
    kind: 'send_photo',
    payload: { chat_id: Number(binding.chat_id), ...(binding.thread_id ? { thread_id: Number(binding.thread_id) } : {}), storage_path: path },
    priority: PRIORITY.normal,
    chatId: binding.chat_id,
    tournamentId,
    createdBy: user.id,
    expiresAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
  });
  unwrap(await getDb().from('tournaments').update({ results_template_id: templateId }).eq('id', tournamentId), 'render.remember_template');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'results.image_sent', objectType: 'group', objectId: groupId, tournamentId, after: { template: templateId, skipped: skippedRanks.length }, ip: meta.ip, userAgent: meta.userAgent });
  return { skippedRanks };
}
