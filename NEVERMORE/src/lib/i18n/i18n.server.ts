import 'server-only';
import { headers } from 'next/headers';
import { getDictionary, isLocale, type Dict, type Locale } from '@/lib/i18n/dictionaries';

/**
 * Язык запроса. Middleware кладёт его в заголовок x-nm-locale: для публичных страниц —
 * по cookie nm_lang или Accept-Language, для панели, Mini App и API — всегда «ru».
 */
export function getLocale(): Locale {
  try {
    const v = headers().get('x-nm-locale');
    return isLocale(v) ? v : 'ru';
  } catch {
    return 'ru';
  }
}

export function getDict(): Dict {
  return getDictionary(getLocale());
}
