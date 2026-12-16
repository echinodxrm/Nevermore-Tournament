'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { clearPublicCache } from '@/lib/public-cache.server';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { z } from 'zod';
import { formToObject, parseForm, revalidateEverything, runAction, zodFieldErrors } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { unsetTournamentHeader, uploadAndSetTournamentHeader } from '@/features/media/media-library.service';
import {
  publishSchema,
  tournamentFieldsSchema,
  tournamentIdSchema,
  tournamentUpdateSchema,
} from '@/features/tournaments/tournaments.schemas';
import {
  createTournament,
  deleteTournament,
  setTournamentLinks,
  setTournamentPublished,
  updateTournament,
} from '@/features/tournaments/tournaments.service';

const FIELDS = ['title', 'description', 'startsAt', 'endsAt', 'prizeText', 'formatText'] as const;

function revalidatePublic(): void {
  clearPublicCache();
  revalidatePath('/', 'layout');
}

export async function createTournamentAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let createdId: string | null = null;
  const result = await runAction<undefined>('tournaments.create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = tournamentFieldsSchema.safeParse(formToObject(form, FIELDS));
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    createdId = await createTournament(user, parsed.data, getRequestMeta());
    return { ok: true };
  });
  if (result.ok && createdId) {
    revalidatePath('/panel/tournaments');
    redirect(`/panel/tournaments/${createdId}?created=1`);
  }
  return result;
}

export async function updateTournamentAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('tournaments.update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = tournamentUpdateSchema.safeParse(formToObject(form, ['id', 'status', ...FIELDS]));
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    await updateTournament(user, parsed.data.id, parsed.data, getRequestMeta());
    revalidatePath(`/panel/tournaments/${parsed.data.id}`);
    revalidatePublic();
    return { ok: true, message: 'Сохранено' };
  });
}

export async function publishTournamentAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('tournaments.publish', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = publishSchema.safeParse(formToObject(form, ['id', 'publish']));
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    await setTournamentPublished(user, parsed.data.id, parsed.data.publish, getRequestMeta());
    revalidatePath(`/panel/tournaments/${parsed.data.id}`);
    revalidatePublic();
    return { ok: true, message: parsed.data.publish ? 'Турнир опубликован' : 'Турнир скрыт и снова стал черновиком' };
  });
}

export async function deleteTournamentAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let deleted = false;
  const result = await runAction<undefined>('tournaments.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = tournamentIdSchema.safeParse(formToObject(form, ['id']));
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    await deleteTournament(user, parsed.data.id, getRequestMeta());
    deleted = true;
    return { ok: true };
  });
  if (result.ok && deleted) {
    revalidatePublic();
    redirect('/panel/tournaments?deleted=1');
  }
  return result;
}

export async function uploadTournamentBannerAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('tournaments.banner', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = tournamentIdSchema.safeParse(formToObject(form, ['id']));
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    const file = form.get('file');
    if (!(file instanceof File)) return { ok: false, error: 'Выберите файл PNG, JPG или WEBP' };
    await uploadAndSetTournamentHeader(user, parsed.data.id, file, getRequestMeta());
    revalidatePath(`/panel/tournaments/${parsed.data.id}`);
    revalidatePublic();
    return { ok: true, message: 'Шапка обновлена и сохранена в библиотеке' };
  });
}

export async function removeTournamentBannerAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('tournaments.banner_remove', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const parsed = tournamentIdSchema.safeParse(formToObject(form, ['id']));
    if (!parsed.success) return { ok: false, error: 'Неверный запрос' };
    await unsetTournamentHeader(user, parsed.data.id, getRequestMeta());
    revalidatePath(`/panel/tournaments/${parsed.data.id}`);
    revalidatePublic();
    return { ok: true, message: 'Шапка снята. Файл остался в библиотеке «Шапки»' };
  });
}

const tgLink = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https:\/\/t\.me\/[A-Za-z0-9_+/-]{2,120}$/.test(v), 'Ссылка вида https://t.me/…');
const linksSchema = z.object({ id: z.string().uuid(), organizerUrl: tgLink, captainChatUrl: tgLink });

export async function setTournamentLinksAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('tournament.links', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(linksSchema, form, ['id', 'organizerUrl', 'captainChatUrl']);
    if (!p.ok) return p.result;
    await setTournamentLinks(user, p.data.id, { organizerUrl: p.data.organizerUrl, captainChatUrl: p.data.captainChatUrl }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Ссылки сохранены' };
  });
}
