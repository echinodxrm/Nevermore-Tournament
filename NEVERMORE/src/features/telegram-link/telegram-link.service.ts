import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { writeAudit } from '@/features/audit/audit.service';
import { generateLinkCode, hashLinkCode, LINK_CODE_TTL_SECONDS } from '@/lib/security/link-code.crypto';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

const MAX_CODES_PER_HOUR = 5;

export type TelegramLinkState = { linked: false } | { linked: true; telegramUserId: number; username: string | null; linkedAt: string };

export async function getTelegramLinkState(user: SessionUser): Promise<TelegramLinkState> {
  const row = unwrapMaybe(
    await getDb()
      .from('tg_organizers')
      .select('telegram_user_id, linked_at')
      .eq('user_id', user.id)
      .maybeSingle(),
    'tg_link.state',
  ) as { telegram_user_id: number; linked_at: string } | null;
  if (!row) return { linked: false };
  const tg = unwrapMaybe(
    await getDb().from('tg_users').select('last_username').eq('telegram_user_id', row.telegram_user_id).maybeSingle(),
    'tg_link.tg_user',
  ) as { last_username: string | null } | null;
  return { linked: true, telegramUserId: row.telegram_user_id, username: tg?.last_username ?? null, linkedAt: row.linked_at };
}

/** Выдать одноразовый код. Сам код показывается один раз и нигде не хранится. */
export async function issueLinkCode(user: SessionUser, meta: RequestMeta): Promise<{ code: string; expiresAt: string }> {
  const db = getDb();
  const since = new Date(Date.now() - 3600 * 1000).toISOString();
  const { count, error } = await db
    .from('tg_link_codes')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .gte('created_at', since);
  if (error) unwrap({ data: null, error }, 'tg_link.count');
  if ((count ?? 0) >= MAX_CODES_PER_HOUR) throw new AppError('rate_limited', 'Не больше 5 кодов в час. Используйте последний выданный код');

  // Предыдущие коды гасятся: действует только последний
  unwrap(
    await db
      .from('tg_link_codes')
      .update({ expires_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .is('consumed_at', null)
      .gt('expires_at', new Date().toISOString()),
    'tg_link.expire_old',
  );

  const code = generateLinkCode();
  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_SECONDS * 1000).toISOString();
  unwrap(
    await db.from('tg_link_codes').insert({ user_id: user.id, code_hash: hashLinkCode(code), expires_at: expiresAt }),
    'tg_link.insert',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.link_code_issued',
    objectType: 'app_user',
    objectId: user.id,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { code, expiresAt };
}

export async function unlinkTelegram(user: SessionUser, meta: RequestMeta): Promise<void> {
  const removed = unwrap(
    await getDb().from('tg_organizers').delete().eq('user_id', user.id).select('telegram_user_id'),
    'tg_link.unlink',
  ) as Array<{ telegram_user_id: number }>;
  if (removed.length === 0) throw new AppError('not_found', 'Telegram-аккаунт не был привязан');
  // Сессии Mini App этого Telegram-аккаунта больше не дают доступа к панели
  unwrap(
    await getDb()
      .from('tma_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('telegram_user_id', removed[0]?.telegram_user_id ?? 0)
      .is('revoked_at', null),
    'tg_link.revoke_tma',
  );
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'telegram.unlink',
    objectType: 'app_user',
    objectId: user.id,
    before: { telegram_user_id: removed[0]?.telegram_user_id ?? null },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
}
