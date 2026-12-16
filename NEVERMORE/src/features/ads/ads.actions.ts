'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { revalidateEverything, runAction, zodFieldErrors } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { deleteAd, saveAd } from '@/features/ads/ads.service';
import { adFieldsSchema } from '@/features/ads/ads.helpers';

const idSchema = z.string().uuid();

export async function saveAdAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('ads.save', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const rawId = form.get('id');
    const id = typeof rawId === 'string' && rawId ? rawId : null;
    if (id && !idSchema.safeParse(id).success) return { ok: false, error: 'Неверное объявление' };
    const str = (k: string) => (typeof form.get(k) === 'string' ? (form.get(k) as string) : undefined);
    const parsed = adFieldsSchema.safeParse({
      slot: str('slot'),
      title: str('title'),
      subtitle: str('subtitle'),
      linkUrl: str('linkUrl'),
      isActive: form.get('isActive') === 'on',
      startsAt: str('startsAt'),
      endsAt: str('endsAt'),
      position: str('position') || '0',
    });
    if (!parsed.success) return { ok: false, error: 'Проверьте поля', fieldErrors: zodFieldErrors(parsed.error) };
    const file = form.get('file');
    await saveAd(user, id, parsed.data, file instanceof File && file.size > 0 ? file : null, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: id ? 'Объявление сохранено' : 'Объявление добавлено' };
  });
}

export async function deleteAdAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('ads.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const id = idSchema.safeParse(form.get('id'));
    if (!id.success) return { ok: false, error: 'Неверное объявление' };
    await deleteAd(user, id.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Объявление удалено' };
  });
}
