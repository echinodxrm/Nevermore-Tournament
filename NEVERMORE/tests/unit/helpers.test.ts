import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName, slugify } from '../../src/lib/slug.helpers.ts';
import { formatLinkCode, generateLinkCode, hashLinkCode, LINK_CODE_ALPHABET, normalizeLinkCode } from '../../src/lib/security/link-code.crypto.ts';
import { TokenBucketLimiter } from '../../src/lib/security/rate-limit.memory.ts';
import { redact } from '../../src/lib/app-logger.logger.ts';

test('slugify: транслитерация и чистка', () => {
  assert.equal(slugify('Nevermore Cup: Осень 2026!'), 'nevermore-cup-osen-2026');
  assert.equal(slugify('  ---  '), '');
  assert.equal(slugify('Щука Ёж'), 'schuka-ezh');
});

test('normalizeName: регистр, пробелы, похожие символы, невидимые символы', () => {
  assert.equal(normalizeName('  TEAM   Nevermore '), normalizeName('team nevermore'));
  assert.equal(normalizeName('NЕVЕRMОRЕ'), normalizeName('NEVERMORE')); // кириллические Е и О
  assert.equal(normalizeName('Ne​ver'), 'never');
});

test('код привязки: алфавит, нормализация ввода, хэш', () => {
  const code = generateLinkCode();
  assert.equal(code.length, 8);
  for (const ch of code) assert.ok(LINK_CODE_ALPHABET.includes(ch));
  assert.equal(normalizeLinkCode(` ${formatLinkCode(code).toLowerCase()} `), code);
  assert.equal(normalizeLinkCode('ABCD-EFG'), null);
  assert.equal(normalizeLinkCode('ABCD-EFG0'), null); // 0 нет в алфавите
  assert.match(hashLinkCode(code), /^[0-9a-f]{64}$/);
});

test('token bucket: лимит и пополнение', () => {
  const l = new TokenBucketLimiter({ capacity: 2, refillPerSecond: 1 });
  assert.equal(l.take('ip', 0), true);
  assert.equal(l.take('ip', 0), true);
  assert.equal(l.take('ip', 0), false);
  assert.equal(l.take('other', 0), true);
  assert.equal(l.take('ip', 1000), true);
});

test('логи: секреты вырезаются', () => {
  const out = redact({ username: 'org', password: 'p', nested: { token_hash: 'h', room_password: 'r', ok: 1 }, authorization: 'Bearer x' }) as Record<string, unknown>;
  assert.equal(out.password, '[redacted]');
  assert.equal(out.authorization, '[redacted]');
  assert.deepEqual(out.nested, { token_hash: '[redacted]', room_password: '[redacted]', ok: 1 });
  assert.equal(out.username, 'org');
});

test('местное время: Алматы видит своё время, Москва — нет подсказки', async () => {
  const { localTimeHint } = await import('../../src/lib/helpers.format.ts');
  const iso = '2026-12-05T15:00:00Z'; // 18:00 МСК
  assert.equal(localTimeHint(iso, 'Europe/Moscow'), null);
  assert.equal(localTimeHint(iso, null), null);
  assert.equal(localTimeHint(iso, 'Not/AZone'), null);
  assert.match(localTimeHint(iso, 'Asia/Almaty') ?? '', /у вас 20:00/);
  // Владивосток: уже следующий день — с датой
  assert.match(localTimeHint('2026-12-05T20:00:00Z', 'Asia/Vladivostok') ?? '', /у вас 6 дек\.?, 06:00/);
});

test('отчёт /proof для копирования: без HTML, с исходными символами', async () => {
  const { reportToPlain } = await import('../../src/features/proofs/proof-report.helpers.ts');
  assert.equal(reportToPlain('Команда: <b>A&lt;b&gt; &amp; Co</b>\n@p1 — ✅'), 'Команда: A<b> & Co\n@p1 — ✅');
});
