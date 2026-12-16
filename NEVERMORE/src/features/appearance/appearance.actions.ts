'use server';

import { z } from 'zod';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { saveThemeSettings, setMascot } from '@/features/appearance/appearance.service';
import { THEMES, THEME_LABELS, themeSettingsSchema } from '@/features/appearance/theme.helpers';

export async function saveThemeAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('site.theme', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const schedule = THEMES.filter((t) => t !== 'default').flatMap((t) => {
      if (form.get(`on_${t}`) !== 'on') return [];
      const auto = t === 'easter' && form.get('easter_auto') === 'on';
      return [{ theme: t, from: auto ? 'auto' : String(form.get(`from_${t}`) ?? ''), to: auto ? 'auto' : String(form.get(`to_${t}`) ?? '') }];
    });
    const parsed = themeSettingsSchema.safeParse({ mode: form.get('mode'), manualTheme: form.get('manualTheme'), schedule });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Проверьте поля' };
    await saveThemeSettings(user, parsed.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: parsed.data.mode === 'manual' ? `Тема «${THEME_LABELS[parsed.data.manualTheme]}» включена` : 'Темы будут меняться по датам' };
  });
}

const mascotSchema = z.object({ theme: z.enum(THEMES), remove: z.string().optional() });

export async function setMascotAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('site.mascot', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = mascotSchema.safeParse({ theme: form.get('theme'), remove: form.get('remove') ?? undefined });
    if (!p.success) return { ok: false, error: 'Неверная тема' };
    const file = form.get('file');
    const remove = p.data.remove === '1';
    if (!remove && !(file instanceof File && file.size > 0)) return { ok: false, error: 'Выберите PNG с прозрачным фоном' };
    await setMascot(user, p.data.theme, remove ? null : (file as File), getRequestMeta());
    revalidateEverything();
    return { ok: true, message: remove ? 'Маскот убран' : 'Маскот загружен' };
  });
}
