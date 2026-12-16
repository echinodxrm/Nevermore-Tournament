import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { ownerSubscriptionActive } from '@/features/telegram/telegram-outbox.service';
import { buildAutopostText, type AutopostInput } from '@/features/results/results-autopost.text';
import { htmlToDiscord, isDiscordWebhook, maskWebhook } from '@/features/discord/discord.helpers';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Discord (вебхук канала): итоги игр и новости турнира. Адрес проверяется регуляркой
 * (только Discord — защита от SSRF), хранится только на сервере, наружу — маска.
 * Отправка не блокирует публикацию: таймаут 8 с, ошибка пишется в last_error.
 */

type Row = { webhook_url: string; enabled: boolean; results: boolean; news: boolean; last_error: string | null; updated_at: string };

export type DiscordSettings = { connected: boolean; masked: string | null; enabled: boolean; results: boolean; news: boolean; lastError: string | null; updatedAt: string | null };

export async function getDiscordSettings(user: SessionUser, tournamentId: string): Promise<DiscordSettings> {
  await requireTournamentAccess(user, tournamentId, 'tournament.view');
  const row = unwrapMaybe(await getDb().from('tournament_discord').select('webhook_url, enabled, results, news, last_error, updated_at').eq('tournament_id', tournamentId).maybeSingle(), 'discord.get') as Row | null;
  if (!row) return { connected: false, masked: null, enabled: false, results: true, news: true, lastError: null, updatedAt: null };
  return { connected: true, masked: maskWebhook(row.webhook_url), enabled: row.enabled, results: row.results, news: row.news, lastError: row.last_error, updatedAt: row.updated_at };
}

export async function saveDiscordSettings(
  user: SessionUser,
  tournamentId: string,
  input: { webhookUrl: string | null; enabled: boolean; results: boolean; news: boolean },
  meta: RequestMeta,
): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  const existing = unwrapMaybe(await getDb().from('tournament_discord').select('webhook_url').eq('tournament_id', tournamentId).maybeSingle(), 'discord.existing') as { webhook_url: string } | null;
  const url = input.webhookUrl?.trim() || existing?.webhook_url || null;
  if (!url) throw new AppError('validation', 'Вставьте адрес вебхука', { webhookUrl: 'Нужен адрес вебхука' });
  if (!isDiscordWebhook(url)) throw new AppError('validation', 'Это не адрес вебхука Discord', { webhookUrl: 'Discord → Настройки канала → Интеграции → Вебхуки → «Копировать URL»' });
  unwrap(
    await getDb()
      .from('tournament_discord')
      .upsert({ tournament_id: tournamentId, webhook_url: url, enabled: input.enabled, results: input.results, news: input.news, last_error: null, updated_by: user.id }, { onConflict: 'tournament_id' }),
    'discord.save',
  );
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'discord.settings', objectType: 'tournament', objectId: tournamentId, tournamentId, after: { enabled: input.enabled, results: input.results, news: input.news, replaced: Boolean(input.webhookUrl) }, ip: meta.ip, userAgent: meta.userAgent });
}

export async function removeDiscord(user: SessionUser, tournamentId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  unwrap(await getDb().from('tournament_discord').delete().eq('tournament_id', tournamentId), 'discord.remove');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'discord.removed', objectType: 'tournament', objectId: tournamentId, tournamentId, ip: meta.ip, userAgent: meta.userAgent });
}

async function send(tournamentId: string, url: string, content: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let error: string | null = null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content, username: 'Nevermore', allowed_mentions: { parse: [] } }),
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (!res.ok) error = res.status === 404 || res.status === 401 ? 'Вебхук удалён или недействителен — создайте новый' : `Discord ответил ${res.status}`;
  } catch (e) {
    error = e instanceof Error && e.name === 'AbortError' ? 'Discord не ответил за 8 секунд' : 'Не удалось связаться с Discord';
  } finally {
    clearTimeout(timer);
  }
  await getDb().from('tournament_discord').update({ last_error: error }).eq('tournament_id', tournamentId);
  if (error) logger.warn('discord.send_failed', { tournamentId, error });
  return error === null;
}

async function activeWebhook(tournamentId: string, kind: 'results' | 'news'): Promise<string | null> {
  const row = unwrapMaybe(await getDb().from('tournament_discord').select('webhook_url, enabled, results, news').eq('tournament_id', tournamentId).maybeSingle(), 'discord.active') as Pick<Row, 'webhook_url' | 'enabled' | 'results' | 'news'> | null;
  if (!row || !row.enabled || !row[kind]) return null;
  // Подписка организатора — то же правило, что для бота (SEC-5)
  if (!(await ownerSubscriptionActive(tournamentId))) return null;
  return row.webhook_url;
}

export async function postResultsToDiscord(tournamentId: string, input: AutopostInput): Promise<void> {
  try {
    const url = await activeWebhook(tournamentId, 'results');
    if (url) await send(tournamentId, url, htmlToDiscord(buildAutopostText(input, { maxRows: 16, limit: 1900 })));
  } catch (error) {
    logger.warn('discord.results_failed', { tournamentId, error });
  }
}

export async function postNewsToDiscord(tournamentId: string, title: string, lead: string, url: string | null): Promise<void> {
  try {
    const hook = await activeWebhook(tournamentId, 'news');
    if (hook) await send(tournamentId, hook, htmlToDiscord(`📰 <b>${escape(title)}</b>\n${escape(lead)}${url ? `\n${url}` : ''}`));
  } catch (error) {
    logger.warn('discord.news_failed', { tournamentId, error });
  }
}

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function sendDiscordTest(user: SessionUser, tournamentId: string): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'telegram.publish');
  const row = unwrapMaybe(await getDb().from('tournament_discord').select('webhook_url').eq('tournament_id', tournamentId).maybeSingle(), 'discord.test') as { webhook_url: string } | null;
  if (!row) throw new AppError('validation', 'Сначала сохраните вебхук');
  const t = unwrap(await getDb().from('tournaments').select('title').eq('id', tournamentId).single(), 'discord.title') as { title: string };
  const ok = await send(tournamentId, row.webhook_url, htmlToDiscord(`✅ Канал подключён к турниру <b>${escape(t.title)}</b>. Сюда будут приходить итоги игр и новости.`));
  if (!ok) throw new AppError('validation', 'Discord не принял сообщение — проверьте вебхук (ошибка показана в карточке)');
}
