import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { toActor } from '@/features/auth/auth.guards';
import { canInTournament } from '@/features/roles/permissions.policy';
import { listAccessibleTournamentIds, requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { reportToPlain } from '@/features/proofs/proof-report.helpers';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/** Пруфы на сайте: составы, журнал заявок с отчётом, решения судьи. Право — proofs.review. */
export type ProofRoster = {
  id: string;
  teamName: string;
  teamId: string | null;
  linkedTeam: { name: string; tag: string } | null;
  teamMatch: 'matched' | 'ambiguous' | 'none';
  status: 'ok' | 'problem';
  lastRecheckAt: string | null;
  updatedAt: string;
  members: Array<{ telegramUserId: number; username: string | null }>;
  candidates: Array<{ id: string; name: string; tag: string }>;
};

export type ProofAttemptItem = {
  id: string;
  kind: 'submit' | 'recheck';
  teamName: string;
  status: 'accepted' | 'rejected' | 'pending';
  valid: number;
  total: number;
  min: number;
  createdAt: string;
  reportPlain: string;
};

export type ProofBoard = {
  tournament: { id: string; title: string };
  settings: Array<{ channels: string[]; min: number; max: number; recheckMinutes: number; chatTitle: string | null; threadId: number | null }>;
  rosters: ProofRoster[];
  attempts: ProofAttemptItem[];
  canReview: boolean;
};

export async function listProofTournaments(user: SessionUser): Promise<Array<{ id: string; title: string }>> {
  const ids = await listAccessibleTournamentIds(user);
  let q = getDb().from('tournaments').select('id, title').order('created_at', { ascending: false }).limit(50);
  if (ids !== 'all') {
    if (ids.length === 0) return [];
    q = q.in('id', ids);
  }
  return unwrap(await q, 'proofs.tournaments') as Array<{ id: string; title: string }>;
}

export async function getProofBoard(user: SessionUser, tournamentId: string): Promise<ProofBoard> {
  const access = await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const canReview = canInTournament(toActor(user), 'proofs.review', access.context);
  if (!canReview) throw new AppError('forbidden', 'Нужно право «Пруфы» в этом турнире');
  const db = getDb();
  const [tRes, sRes, rRes, aRes] = await Promise.all([
    db.from('tournaments').select('id, title').eq('id', tournamentId).single(),
    db.from('proof_settings').select('channels, min_valid_players, max_players, recheck_minutes, tg_chat_bindings(chat_title, thread_id, is_active)').eq('tournament_id', tournamentId),
    db
      .from('rosters')
      .select('id, team_name, team_id, team_match, status, last_recheck_at, updated_at, teams(name, tag), roster_members(telegram_user_id, username)')
      .eq('tournament_id', tournamentId)
      .order('updated_at', { ascending: false })
      .limit(200),
    db
      .from('proof_attempts')
      .select('id, kind, team_name, status, valid_count, total_count, min_required, created_at, report')
      .eq('tournament_id', tournamentId)
      .order('created_at', { ascending: false })
      .limit(60),
  ]);
  const settings = unwrap(sRes, 'proofs.settings') as unknown as Array<{
    channels: Array<{ title: string }>;
    min_valid_players: number;
    max_players: number;
    recheck_minutes: number;
    tg_chat_bindings: { chat_title: string | null; thread_id: number | null; is_active: boolean } | null;
  }>;
  const rosters = unwrap(rRes, 'proofs.rosters') as unknown as Array<{
    id: string;
    team_name: string;
    team_id: string | null;
    team_match: 'matched' | 'ambiguous' | 'none';
    status: 'ok' | 'problem';
    last_recheck_at: string | null;
    updated_at: string;
    teams: { name: string; tag: string } | null;
    roster_members: Array<{ telegram_user_id: number; username: string | null }>;
  }>;
  const attempts = unwrap(aRes, 'proofs.attempts') as Array<{
    id: string;
    kind: 'submit' | 'recheck';
    team_name: string;
    status: 'accepted' | 'rejected' | 'pending';
    valid_count: number;
    total_count: number;
    min_required: number;
    created_at: string;
    report: string;
  }>;
  // Кандидаты для ручной связи: составы без команды библиотеки
  const unlinked = rosters.filter((r) => !r.team_id).slice(0, 30);
  const candidates = new Map<string, Array<{ id: string; name: string; tag: string }>>();
  await Promise.all(
    unlinked.map(async (r) => {
      const res = await db.rpc('search_teams', { p_query: r.team_name.toLowerCase(), p_limit: 5 });
      candidates.set(r.id, ((res.data ?? []) as Array<{ id: string; name: string; tag: string }>).map((t) => ({ id: t.id, name: t.name, tag: t.tag })));
    }),
  );
  const t = unwrap(tRes, 'proofs.tournament') as { id: string; title: string };
  return {
    tournament: t,
    canReview,
    settings: settings.map((s) => ({
      channels: (s.channels ?? []).map((c) => c.title),
      min: s.min_valid_players,
      max: s.max_players,
      recheckMinutes: s.recheck_minutes,
      chatTitle: s.tg_chat_bindings?.chat_title ?? null,
      threadId: s.tg_chat_bindings?.thread_id ?? null,
    })),
    rosters: rosters.map((r) => ({
      id: r.id,
      teamName: r.team_name,
      teamId: r.team_id,
      linkedTeam: r.teams,
      teamMatch: r.team_match,
      status: r.status,
      lastRecheckAt: r.last_recheck_at,
      updatedAt: r.updated_at,
      members: r.roster_members.map((m) => ({ telegramUserId: Number(m.telegram_user_id), username: m.username })),
      candidates: candidates.get(r.id) ?? [],
    })),
    attempts: attempts.map((a) => ({
      id: a.id,
      kind: a.kind,
      teamName: a.team_name,
      status: a.status,
      valid: a.valid_count,
      total: a.total_count,
      min: a.min_required,
      createdAt: a.created_at,
      reportPlain: reportToPlain(a.report),
    })),
  };
}

async function rosterIn(tournamentId: string, rosterId: string): Promise<{ id: string; team_name: string; status: string }> {
  const r = unwrapMaybe(await getDb().from('rosters').select('id, team_name, status').eq('id', rosterId).eq('tournament_id', tournamentId).maybeSingle(), 'proofs.roster') as {
    id: string;
    team_name: string;
    status: string;
  } | null;
  if (!r) throw new AppError('not_found', 'Состав не найден');
  return r;
}

function audit(user: SessionUser, meta: RequestMeta, tournamentId: string, action: string, objectId: string, after: Record<string, unknown>) {
  return writeAudit({ actorUserId: user.id, actorRole: user.role, action, objectType: 'roster', objectId, tournamentId, after, ip: meta.ip, userAgent: meta.userAgent });
}

/** Решение судьи по проблемному составу: принять как есть или освободить аккаунты. */
export async function decideRoster(user: SessionUser, tournamentId: string, rosterId: string, decision: 'accept' | 'release', meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'proofs.review');
  const r = await rosterIn(tournamentId, rosterId);
  if (decision === 'accept') unwrap(await getDb().from('rosters').update({ status: 'ok', updated_at: new Date().toISOString() }).eq('id', r.id), 'proofs.accept');
  else unwrap(await getDb().from('rosters').delete().eq('id', r.id), 'proofs.release');
  await audit(user, meta, tournamentId, decision === 'accept' ? 'roster.accepted' : 'roster.released', r.id, { team: r.team_name, was: r.status });
}

/** Замена игрока: судья снимает аккаунт с состава — после этого его можно подать в другой заявке. */
export async function removeRosterMember(user: SessionUser, tournamentId: string, rosterId: string, telegramUserId: number, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'roster.replace');
  const r = await rosterIn(tournamentId, rosterId);
  const removed = unwrap(
    await getDb().from('roster_members').delete().eq('roster_id', r.id).eq('telegram_user_id', telegramUserId).select('username'),
    'proofs.member_remove',
  ) as Array<{ username: string | null }>;
  if (!removed.length) throw new AppError('not_found', 'Игрок не найден в составе');
  await audit(user, meta, tournamentId, 'roster.member_removed', r.id, { team: r.team_name, username: removed[0]?.username ?? null });
}

/** Ручная связь состава с командой библиотеки (когда совпадение неоднозначно или команды нет). */
export async function linkRosterTeam(user: SessionUser, tournamentId: string, rosterId: string, teamId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'proofs.review');
  const r = await rosterIn(tournamentId, rosterId);
  const team = unwrapMaybe(await getDb().from('teams').select('id, name').eq('id', teamId).maybeSingle(), 'proofs.team') as { id: string; name: string } | null;
  if (!team) throw new AppError('not_found', 'Команда не найдена');
  unwrap(await getDb().from('rosters').update({ team_id: team.id, team_match: 'matched', updated_at: new Date().toISOString() }).eq('id', r.id), 'proofs.link');
  await audit(user, meta, tournamentId, 'roster.linked', r.id, { team: team.name });
}
