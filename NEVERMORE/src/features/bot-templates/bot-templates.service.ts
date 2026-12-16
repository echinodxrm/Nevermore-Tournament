import 'server-only';
import { getDb, unwrap } from '@/lib/database.client';
import { writeAudit } from '@/features/audit/audit.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';
import { BOT_TEMPLATE_KINDS, type BotTemplateKind } from '@/features/bot-templates/bot-templates.helpers';

export type BotTemplateRow = { kind: BotTemplateKind; html: string; updatedAt: string };

/** Свои шаблоны пользователя (они применяются ко всем его турнирам). */
export async function listMyBotTemplates(user: SessionUser): Promise<BotTemplateRow[]> {
  const rows = unwrap(await getDb().from('bot_templates').select('kind, html, updated_at').eq('user_id', user.id), 'bot_templates.list') as Array<{ kind: BotTemplateKind; html: string; updated_at: string }>;
  return rows.filter((r) => BOT_TEMPLATE_KINDS.includes(r.kind)).map((r) => ({ kind: r.kind, html: r.html, updatedAt: r.updated_at }));
}

export async function resetMyBotTemplate(user: SessionUser, kind: BotTemplateKind, meta: RequestMeta): Promise<void> {
  unwrap(await getDb().from('bot_templates').delete().eq('user_id', user.id).eq('kind', kind), 'bot_templates.reset');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'bot_template.reset', objectType: 'bot_template', objectId: null, after: { kind }, ip: meta.ip, userAgent: meta.userAgent });
}
