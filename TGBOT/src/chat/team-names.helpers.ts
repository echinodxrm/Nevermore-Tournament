import { randomBytes } from 'node:crypto';
import { normalizeName } from '../proof/proof-submission.parser.ts';

/** Та же транслитерация и формат slug, что на сайте (NEVERMORE/src/lib/slug.helpers.ts). */
const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', қ: 'k', ғ: 'g', ү: 'u', ұ: 'u', ң: 'n', ө: 'o', һ: 'h', і: 'i', ә: 'a',
};

export function slugify(input: string, maxLength = 48): string {
  let out = '';
  for (const ch of input.normalize('NFKC').toLowerCase()) out += TRANSLIT[ch] ?? ch;
  return out
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

/** Данные для bot_team_upsert: нормализованные название и тег, уникальный slug. */
export function teamIdentity(name: string, tag: string): { name: string; nameNorm: string; tag: string; tagNorm: string; slug: string } {
  const cleanName = name.trim().slice(0, 48);
  const cleanTag = tag.trim().slice(0, 12);
  const base = slugify(cleanName) || 'team';
  return {
    name: cleanName,
    nameNorm: normalizeName(cleanName),
    tag: cleanTag,
    tagNorm: normalizeName(cleanTag) || cleanTag.toLowerCase(),
    slug: `${base}-${randomBytes(3).toString('hex').slice(0, 4)}`,
  };
}
