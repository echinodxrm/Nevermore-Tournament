'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { lobbyClearSchema, lobbySaveSchema } from '@/features/lobby/lobby.schemas';
import { clearLobby, saveLobby } from '@/features/lobby/lobby.service';

export async function saveLobbyAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('lobby.save', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(lobbySaveSchema, form, ['tournamentId', 'groupId', 'matchId', 'roomId', 'password', 'autoDeleteMinutes', 'publish', 'dmCaptains']);
    if (!p.ok) return p.result;
    const { tournamentId, groupId, ...input } = p.data;
    const r = await saveLobby(user, tournamentId, groupId, input, getRequestMeta());
    revalidateEverything();
    const parts = [r.published ? 'Сохранено и отправлено в тему лобби (в первую очередь)' : 'Сохранено. В чат пока не отправлялось'];
    if (r.dmCaptains > 0) parts.push(`капитанам в личку: ${r.dmCaptains} (за 15 минут до старта)`);
    return { ok: true, message: parts.join('; ') };
  });
}

export async function clearLobbyAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('lobby.clear', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(lobbyClearSchema, form, ['tournamentId', 'groupId', 'matchId']);
    if (!p.ok) return p.result;
    await clearLobby(user, p.data.tournamentId, p.data.groupId, p.data.matchId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'ID и пароль удалены, опубликованное сообщение бот уберёт' };
  });
}
