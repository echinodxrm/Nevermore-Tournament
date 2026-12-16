import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DEFAULT_SCHEDULE, orthodoxEaster, parseSchedule, resolveTheme, themeSettingsSchema } from '../../src/features/appearance/theme.helpers.ts';
import { adFieldsSchema, adLive, safeAdTarget } from '../../src/features/ads/ads.helpers.ts';
import { externalKeyFor, keySlug, mapPreset, transferPlanSchema } from '../../src/features/transfer/transfer.helpers.ts';
import { bucketTournaments, clockParts } from '../../src/features/tma/tma-home.helpers.ts';

const auto = { mode: 'auto' as const, manualTheme: 'default' as const, schedule: DEFAULT_SCHEDULE };

test('темы: по датам (через Новый год), Пасха авто, ручной режим', () => {
  assert.equal(resolveTheme(auto, new Date('2026-12-20T12:00:00Z')), 'newyear');
  assert.equal(resolveTheme(auto, new Date('2027-01-05T12:00:00Z')), 'newyear');
  assert.equal(resolveTheme(auto, new Date('2027-01-20T12:00:00Z')), 'default');
  assert.equal(resolveTheme(auto, new Date('2026-10-31T12:00:00Z')), 'halloween');
  assert.equal(resolveTheme(auto, new Date('2027-03-21T12:00:00Z')), 'nauryz');
  // МСК: 14 декабря 22:00 UTC — это уже 15-е в Москве
  assert.equal(resolveTheme(auto, new Date('2026-12-14T22:00:00Z')), 'newyear');
  assert.deepEqual(orthodoxEaster(2026), { month: 4, day: 12 });
  assert.deepEqual(orthodoxEaster(2027), { month: 5, day: 2 });
  assert.equal(resolveTheme(auto, new Date('2027-05-03T12:00:00Z')), 'easter');
  assert.equal(resolveTheme({ ...auto, mode: 'manual', manualTheme: 'halloween' }, new Date('2026-12-20T12:00:00Z')), 'halloween');
});

test('темы: проверка расписания', () => {
  assert.ok(themeSettingsSchema.safeParse(auto).success);
  assert.ok(!themeSettingsSchema.safeParse({ ...auto, schedule: [{ theme: 'newyear', from: 'auto', to: 'auto' }] }).success);
  assert.ok(!themeSettingsSchema.safeParse({ ...auto, schedule: [{ theme: 'newyear', from: '13-01', to: '01-10' }] }).success);
  assert.deepEqual(parseSchedule([{ theme: 'x', from: '1', to: '2' }, { theme: 'halloween', from: '10-25', to: '11-01' }]), [{ theme: 'halloween', from: '10-25', to: '11-01' }]);
});

test('реклама: только https, даты по МСК, показ по датам', () => {
  const ok = adFieldsSchema.safeParse({ slot: 'tma_home', title: 'UC', linkUrl: 'https://t.me/shop', isActive: true, startsAt: '2026-12-06T10:00', endsAt: '', position: '0' });
  assert.ok(ok.success);
  assert.equal(ok.success && ok.data.startsAt, '2026-12-06T10:00:00+03:00');
  for (const bad of ['http://x.ru', 'javascript:alert(1)', 'tg://resolve?domain=x', 'https://a b']) {
    assert.ok(!adFieldsSchema.safeParse({ slot: 'events', title: 'X', linkUrl: bad, isActive: true }).success, bad);
  }
  assert.equal(safeAdTarget('javascript:alert(1)'), null);
  assert.equal(safeAdTarget('https://t.me/x'), 'https://t.me/x');
  const now = new Date('2026-12-06T12:00:00Z');
  assert.equal(adLive({ isActive: true, startsAt: '2026-12-07T00:00:00Z', endsAt: null }, now), false);
  assert.equal(adLive({ isActive: true, startsAt: null, endsAt: '2026-12-06T11:00:00Z' }, now), false);
  assert.equal(adLive({ isActive: true, startsAt: null, endsAt: null }, now), true);
  assert.equal(adLive({ isActive: false, startsAt: null, endsAt: null }, now), false);
});

test('перенос: отпечаток стабилен и не зависит от регистра ссылки', () => {
  const plan = transferPlanSchema.parse({
    title: 'MOON LIGHT TOURNAMENT',
    organizerUrl: 'https://t.me/MOON_LIGHT_TOURNAMENT',
    stages: [{ name: 'Q', advancePerGroup: 6, groups: [{ name: 'A1', startsAt: '2026-12-04T18:00:00Z' }, { name: 'A', startsAt: '2026-12-04T15:00:00Z' }] }],
  });
  assert.equal(externalKeyFor(plan), 'tg:moon_light_tournament:moon-light-tournament:20261204');
  assert.equal(keySlug('Кубок «Зима» S2'), 'kubok-zima-s2');
  assert.equal(mapPreset(['Erangel', ' Miramar ', '']), 'Erangel, Miramar');
  assert.ok(!transferPlanSchema.safeParse({ ...plan, organizerUrl: 'https://evil.com/x' }).success);
  assert.ok(!transferPlanSchema.safeParse({ ...plan, stages: [] }).success);
});

test('перенос: подготовленные планы турниров проходят проверку, без команд и результатов', () => {
  const dir = new URL('../../import/2026-12/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 3);
  const keys = new Set<string>();
  for (const f of files) {
    const raw = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    const p = transferPlanSchema.safeParse(raw);
    assert.ok(p.success, `${f}: ${!p.success && p.error.issues[0]?.message}`);
    assert.ok(!JSON.stringify(raw).match(/"(teams|slots|results)"/), `${f}: только структура`);
    keys.add(raw.externalKey);
  }
  assert.equal(keys.size, files.length);
});

test('главная Mini App: разделы и часы', () => {
  const base = { id: 'x', description: '', bannerUrl: null, status: 'live', startsAt: '2026-12-01T00:00:00Z', endsAt: null, prizeText: '$100', formatText: null, teamsCount: 0, organizerUrl: null, currentStage: 'Q', stageNames: [], nextStartAt: null, slotsFilled: 0, slotsCapacity: 0 } as const;
  const b = bucketTournaments([
    { ...base, slug: 'a', title: 'A', phase: 'finished' },
    { ...base, slug: 'b', title: 'B', phase: 'registration' },
    { ...base, slug: 'c', title: 'C', phase: 'live' },
    { ...base, slug: 'd', title: 'D', phase: 'awaiting' },
  ] as never);
  assert.deepEqual(b.active.map((t) => t.slug), ['c', 'b']);
  assert.deepEqual(b.awaiting.map((t) => t.slug), ['d']);
  assert.deepEqual(b.past.map((t) => t.slug), ['a']);
  const c = clockParts(new Date('2026-12-06T21:05:00Z'), 'Asia/Almaty');
  assert.equal(`${c.hh}:${c.mm}`, '02:05');
});

test('таблицы: ссылка Google → только CSV-выгрузка docs.google.com; CSV для Excel без формул', async () => {
  const { googleSheetCsvUrl, standingsCsv } = await import('../../src/features/import/google-sheet-link.ts');
  assert.equal(
    googleSheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=42'),
    'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/export?format=csv&gid=42',
  );
  assert.equal(googleSheetCsvUrl('https://evil.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit'), null);
  assert.equal(googleSheetCsvUrl('http://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit'), null);
  assert.equal(googleSheetCsvUrl('https://docs.google.com.evil.ru/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'), null);
  const csv = standingsCsv([{ Команда: '=HYPERLINK("x")', Очки: 42 }, { Команда: 'A;B', Очки: 1.5 }], ['Команда', 'Очки']);
  assert.ok(csv.startsWith('﻿Команда;Очки'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")";42`));
  assert.ok(csv.includes('"A;B";1.5'));
});
