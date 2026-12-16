'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { checkboxField, uuidField } from '@/lib/form-fields.schemas';
import { removeDiscord, saveDiscordSettings, sendDiscordTest } from '@/features/discord/discord.service';

const saveSchema = z.object({
  tournamentId: uuidField,
  webhookUrl: z
    .string()
    .trim()
    .max(300, 'Слишком длинный адрес')
    .optional()
    .transform((v) => (v ? v : null)),
  enabled: checkboxField,
  results: checkboxField,
  news: checkboxField,
});
const refSchema = z.object({ tournamentId: uuidField });

export async function saveDiscordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('discord.save', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(saveSchema, form, ['tournamentId', 'webhookUrl', 'enabled', 'results', 'news']);
    if (!p.ok) return p.result;
    await saveDiscordSettings(user, p.data.tournamentId, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Discord сохранён. Нажмите «Проверить», чтобы отправить тестовое сообщение' };
  });
}

export async function testDiscordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('discord.test', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(refSchema, form, ['tournamentId']);
    if (!p.ok) return p.result;
    await sendDiscordTest(user, p.data.tournamentId);
    revalidateEverything();
    return { ok: true, message: 'Сообщение отправлено — проверьте канал' };
  });
}

export async function removeDiscordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('discord.remove', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(refSchema, form, ['tournamentId']);
    if (!p.ok) return p.result;
    await removeDiscord(user, p.data.tournamentId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Discord отключён' };
  });
}
