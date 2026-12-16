'use server';

import { redirect } from 'next/navigation';
import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requireUser } from '@/features/auth/auth.guards';
import { newsCreateSchema, newsPinSchema, newsPublishSchema, newsRefSchema, newsUpdateSchema } from '@/features/news/news.schemas';
import { createNews, deleteNews, setNewsCover, setNewsPinned, setNewsPublished, updateNews } from '@/features/news/news.service';

const KEYS = ['newsId', 'title', 'lead', 'body', 'tournamentId'] as const;

export async function createNewsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let id: string | null = null;
  const result = await runAction<undefined>('news.create', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(newsCreateSchema, form, KEYS);
    if (!p.ok) return p.result;
    id = await createNews(user, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Черновик создан' };
  });
  // Сразу в редактор: обложка и публикация — там
  if (result.ok && id) redirect(`/panel/news/${id}`);
  return result;
}

export async function updateNewsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('news.update', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(newsUpdateSchema, form, KEYS);
    if (!p.ok) return p.result;
    const { newsId, ...fields } = p.data;
    await updateNews(user, newsId, fields, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Сохранено' };
  });
}

export async function publishNewsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('news.publish', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(newsPublishSchema, form, ['newsId', 'publish']);
    if (!p.ok) return p.result;
    await setNewsPublished(user, p.data.newsId, p.data.publish === '1', getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.publish === '1' ? 'Опубликовано — новость видна на сайте' : 'Снято с публикации' };
  });
}

export async function pinNewsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('news.pin', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(newsPinSchema, form, ['newsId', 'pinned']);
    if (!p.ok) return p.result;
    await setNewsPinned(user, p.data.newsId, p.data.pinned, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.pinned ? 'Новость закреплена вверху ленты' : 'Закрепление снято' };
  });
}

export async function uploadNewsCoverAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('news.cover', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(newsRefSchema, form, ['newsId']);
    if (!p.ok) return p.result;
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Выберите файл PNG, JPG или WEBP' };
    await setNewsCover(user, p.data.newsId, file, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Обложка обновлена' };
  });
}

export async function deleteNewsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const result = await runAction<undefined>('news.delete', async () => {
    assertSameOrigin();
    const user = await requireUser();
    const p = parseForm(newsRefSchema, form, ['newsId']);
    if (!p.ok) return p.result;
    await deleteNews(user, p.data.newsId, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Новость удалена' };
  });
  if (result.ok) redirect('/panel/news');
  return result;
}
