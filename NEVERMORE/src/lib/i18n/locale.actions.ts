'use server';

import { cookies } from 'next/headers';
import { assertSameOrigin } from '@/lib/request-context.server';
import { isLocale } from '@/lib/i18n/dictionaries';

/** Переключатель языка публичных страниц: cookie на год, без данных о человеке. */
export async function setLocaleAction(locale: string): Promise<void> {
  assertSameOrigin();
  if (!isLocale(locale)) return;
  cookies().set('nm_lang', locale, { path: '/', maxAge: 365 * 86400, sameSite: 'lax', httpOnly: true, secure: (process.env.APP_BASE_URL ?? '').startsWith('https://') });
}
