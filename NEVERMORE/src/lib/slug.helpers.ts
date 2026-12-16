import { randomBytes } from 'node:crypto';

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', қ: 'k', ғ: 'g', ү: 'u', ұ: 'u', ң: 'n', ө: 'o', һ: 'h', і: 'i', ә: 'a',
};

/** ЧПУ из названия: транслитерация, только [a-z0-9-], без двойных дефисов. */
export function slugify(input: string, maxLength = 48): string {
  const lower = input.normalize('NFKC').toLowerCase();
  let out = '';
  for (const ch of lower) out += TRANSLIT[ch] ?? ch;
  out = out
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return out;
}

/** Уникальный slug: основа + 4 случайных символа. Пустая основа заменяется на префикс. */
export function uniqueSlug(input: string, fallbackPrefix: string): string {
  const base = slugify(input) || fallbackPrefix;
  return `${base}-${randomBytes(3).toString('hex').slice(0, 4)}`;
}

/** Нормализация названий команд для сравнения и поиска дублей (регистр, пробелы, похожие символы). */
const LOOKALIKE: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', '0': 'o', '1': 'i', '3': 'e', '$': 's', '@': 'a', '|': 'i',
};
export function normalizeName(input: string): string {
  const base = input.normalize('NFKC').toLowerCase().replace(/[​-‍﻿]/g, '');
  let out = '';
  for (const ch of base) out += LOOKALIKE[ch] ?? ch;
  return out.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
