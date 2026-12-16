import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName } from '../../src/lib/slug.helpers.ts';
import {
  findDuplicateCandidates,
  levenshtein,
  matchTeamLabel,
  nameSimilarity,
  parseAliasList,
  splitTagAndName,
  type TeamCandidate,
} from '../../src/features/teams/team-matching.helpers.ts';

const team = (id: string, name: string, tag: string, aliases: string[] = []): TeamCandidate => ({
  id,
  name,
  tag,
  nameNormalized: normalizeName(name),
  tagNormalized: normalizeName(tag),
  aliasesNormalized: aliases.map(normalizeName),
});

const library = [
  team('1', 'Natus Vincere', 'NAVI', ['Нави']),
  team('2', 'Team Spirit', 'TS'),
  team('3', 'Vampire Esports', 'VPE'),
  team('4', 'Alpha Wolves', 'AW'),
];

test('нормализация: регистр, пробелы, похожие кириллические буквы, невидимые символы', () => {
  assert.equal(normalizeName('  NaTuS   VINCERE '), 'natus vincere');
  assert.equal(normalizeName('Тeam Sрirit'), normalizeName('Team Spirit'), 'кириллические Т и р как латинские');
  assert.equal(normalizeName('Team​Spirit!!'), normalizeName('TeamSpirit'));
  assert.equal(normalizeName('NAVI'), normalizeName('NAV1'), '1 и i считаются похожими');
});

test('левенштейн и похожесть', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('abc', 'abc'), 0);
  assert.ok(levenshtein('a', 'abcdefgh', 2) > 2);
  assert.equal(nameSimilarity('team spirit', 'spirit team'), 1, 'порядок слов не важен');
  assert.equal(nameSimilarity('alpha wolves', 'alphawolves'), 1, 'пробелы не важны');
  assert.ok(nameSimilarity('natus vincere', 'natus vinsere') > 0.9);
  assert.ok(nameSimilarity('team spirit', 'alpha wolves') < 0.5);
});

test('дубли: то же название, опечатка, алиас, совпадение тега', () => {
  const same = findDuplicateCandidates({ nameNormalized: normalizeName('natus  VINCERE'), tagNormalized: 'x' }, library);
  assert.equal(same[0]?.reason, 'same_name');

  const typo = findDuplicateCandidates({ nameNormalized: normalizeName('Natus Vinsere'), tagNormalized: 'nv' }, library);
  assert.equal(typo[0]?.candidate.id, '1');
  assert.equal(typo[0]?.reason, 'similar_name');

  const alias = findDuplicateCandidates({ nameNormalized: normalizeName('НАВИ'), tagNormalized: 'xx' }, library);
  assert.equal(alias[0]?.reason, 'alias');

  const tag = findDuplicateCandidates({ nameNormalized: normalizeName('Totally New'), tagNormalized: normalizeName('vpe') }, library);
  assert.equal(tag[0]?.reason, 'same_tag');

  const none = findDuplicateCandidates({ nameNormalized: normalizeName('Brand New Squad'), tagNormalized: 'bns' }, library);
  assert.equal(none.length, 0);

  const self = findDuplicateCandidates({ nameNormalized: normalizeName('Team Spirit'), tagNormalized: 'ts', excludeId: '2' }, library);
  assert.equal(self.length, 0, 'при редактировании команда не дубль сама себе');
});

test('сопоставление подписи «[TAG] NAME» со скриншота/Excel', () => {
  const parts = splitTagAndName('[VPE] Vampire Esports');
  assert.deepEqual(parts, { tag: 'VPE', name: 'Vampire Esports' });
  const m = matchTeamLabel(
    { full: normalizeName('[VPE] Vampire Esports'), tag: normalizeName(parts.tag ?? ''), name: normalizeName(parts.name) },
    library,
  );
  assert.equal(m?.candidate.id, '3');
  assert.equal(m?.confident, true);

  const fuzzy = matchTeamLabel({ full: normalizeName('Alpha Wolfes') }, library);
  assert.equal(fuzzy?.candidate.id, '4');

  assert.equal(matchTeamLabel({ full: normalizeName('Completely Unknown') }, library), null);
});

test('алиасы из поля ввода', () => {
  // NAVI — повтор Navi после нормализации; Na`Vi и Нави — разные написания (транслитерации нет, только похожие буквы)
  assert.deepEqual(parseAliasList('Navi, NAVI,  Na`Vi \n Нави', normalizeName), { ok: true, value: ['Navi', 'Na`Vi', 'Нави'] });
  assert.equal(parseAliasList('x'.repeat(49), normalizeName).ok, false);
  assert.equal(parseAliasList(Array.from({ length: 21 }, (_, i) => `a${i}`).join(','), normalizeName).ok, false);
});
