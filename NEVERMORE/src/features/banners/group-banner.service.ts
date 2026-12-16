import 'server-only';
import { randomUUID } from 'node:crypto';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { uploadPrivateFile } from '@/lib/storage-upload.server';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadGroupInTournament } from '@/features/stages/stages.service';
import { enqueueBotJob, PRIORITY } from '@/features/telegram/telegram-outbox.service';
import { renderGroupBanner, type BannerInput } from '@/features/banners/group-banner.server';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

function formatWhen(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  const date = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' });
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
  return `${date} · ${time} МСК`;
}

async function bannerInput(tournamentId: string, groupId: string): Promise<BannerInput> {
  const group = await loadGroupInTournament(tournamentId, groupId);
  const db = getDb();
  const [t, s, slots] = await Promise.all([
    db.from('tournaments').select('title, banner_path').eq('id', tournamentId).single(),
    db.from('stages').select('name').eq('id', group.stage_id).single(),
    db.from('group_slots').select('slot_number, teams(name, tag, logo_path)').eq('group_id', groupId).order('slot_number').limit(64),
  ]);
  const tour = unwrap(t, 'banner.tournament') as { title: string; banner_path: string | null };
  const stage = unwrap(s, 'banner.stage') as { name: string };
  const rows = unwrap(slots, 'banner.slots') as unknown as Array<{ slot_number: number; teams: { name: string; tag: string; logo_path: string | null } | null }>;
  return {
    tournamentTitle: tour.title,
    stageName: stage.name,
    groupName: group.name,
    when: formatWhen(group.starts_at),
    mapName: group.map_name,
    backgroundPath: tour.banner_path,
    capacity: group.capacity,
    slots: rows.map((r) => ({ slotNumber: r.slot_number, name: r.teams?.name ?? null, tag: r.teams?.tag ?? null, logoPath: r.teams?.logo_path ?? null })),
  };
}

export async function renderBanner(user: SessionUser, tournamentId: string, groupId: string): Promise<Buffer> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  return renderGroupBanner(await bannerInput(tournamentId, groupId));
}

export type BannerTarget = { id: string; label: string };

/** Куда можно отправить баннер: темы группы и общие темы турнира. */
export async function listBannerTargets(user: SessionUser, tournamentId: string, groupId: string): Promise<BannerTarget[]> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const rows = unwrap(
    await getDb()
      .from('tg_chat_bindings')
      .select('id, purpose, chat_title, thread_id, group_id')
      .eq('tournament_id', tournamentId)
      .eq('is_active', true)
      .in('purpose', ['banner', 'teamlist', 'general', 'results'])
      .limit(40),
    'banner.targets',
  ) as Array<{ id: string; purpose: string; chat_title: string | null; thread_id: number | null; group_id: string | null }>;
  const label: Record<string, string> = { banner: 'баннеры', teamlist: 'список команд', general: 'общая', results: 'результаты' };
  const order: Record<string, number> = { banner: 0, teamlist: 1, general: 2, results: 3 };
  return rows
    .filter((r) => r.group_id === null || r.group_id === groupId)
    .sort((a, b) => (order[a.purpose] ?? 9) - (order[b.purpose] ?? 9))
    .map((r) => ({ id: r.id, label: `${r.chat_title ?? 'Чат'}${r.thread_id ? ` · тема #${r.thread_id}` : ''} · ${label[r.purpose] ?? r.purpose}` }));
}

export async function sendBanner(user: SessionUser, tournamentId: string, groupId: string, bindingId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  const binding = unwrapMaybe(
    await getDb().from('tg_chat_bindings').select('id, chat_id, thread_id, group_id').eq('id', bindingId).eq('tournament_id', tournamentId).eq('is_active', true).maybeSingle(),
    'banner.binding',
  ) as { id: string; chat_id: number; thread_id: number | null; group_id: string | null } | null;
  if (!binding || (binding.group_id && binding.group_id !== groupId)) throw new AppError('not_found', 'Тема не найдена или бот потерял к ней доступ');
  const input = await bannerInput(tournamentId, groupId);
  const png = await renderGroupBanner(input);
  const path = `renders/${randomUUID()}.png`;
  await uploadPrivateFile(PRIVATE_BUCKET, path, png, 'image/png');
  const caption = [`${input.tournamentTitle} — ${input.stageName}, ${input.groupName}`, input.when].filter(Boolean).join('\n');
  await enqueueBotJob({
    kind: 'send_photo',
    payload: { chat_id: Number(binding.chat_id), ...(binding.thread_id ? { thread_id: Number(binding.thread_id) } : {}), storage_path: path, caption: caption.slice(0, 1024) },
    priority: PRIORITY.background,
    chatId: binding.chat_id,
    tournamentId,
    createdBy: user.id,
    dedupeKey: `banner:${groupId}:${binding.id}`,
    expiresAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
  });
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'group.banner_sent', objectType: 'group', objectId: groupId, tournamentId, after: { binding: binding.id }, ip: meta.ip, userAgent: meta.userAgent });
}
