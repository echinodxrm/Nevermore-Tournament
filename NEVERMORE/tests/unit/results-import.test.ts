import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { buildImportRecords, buildTemplateCsv, detectDelimiter, matchImportRecords, parseDelimited, recordsForGame } from '../../src/features/import/results-import.parser.ts';
import { columnIndex, readXlsxFirstSheet, XlsxError } from '../../src/features/import/xlsx-reader.ts';

test('CSV: разделитель, кавычки, BOM', () => {
  assert.equal(detectDelimiter('a\tb\tc'), '\t');
  assert.equal(detectDelimiter('a;b;c'), ';');
  assert.equal(detectDelimiter('a,b,c'), ',');
  assert.deepEqual(parseDelimited('﻿Команда;Место\n"Black; Ravens";1\r\n"Он ""Лис""";2'), [
    ['Команда', 'Место'],
    ['Black; Ravens', '1'],
    ['Он "Лис"', '2'],
  ]);
});

test('Импорт: заголовки на русском и английском, неявка, итоговая строка, ошибки', () => {
  const p = buildImportRecords(
    parseDelimited('Tag\tTeam\tPlace\tKills\tGame\nBR\tBlack Ravens\t1st\t12\t2\nNV\tNova\tDNP\t\t2\nIW\tIron Wolves\tдва\t3\t2\nИтого\t\t\t15\t'),
  );
  assert.deepEqual(p.columns, { team: 1, tag: 0, place: 2, kills: 3, game: 4, absent: null });
  assert.equal(p.records.length, 3);
  assert.deepEqual(p.records[0], { line: 2, label: '[BR] Black Ravens', game: 2, place: 1, kills: 12, absent: false });
  assert.equal(p.records[1]?.absent, true);
  assert.equal(p.records[2]?.place, null);
  assert.ok(p.warnings.some((w) => w.includes('Строка 4')));
});

test('Импорт без заголовка и выбор игры', () => {
  const p = buildImportRecords(parseDelimited('Black Ravens,1,12\nNova,2,5'));
  assert.equal(p.records.length, 2);
  assert.equal(p.records[1]?.kills, 5);
  const many = buildImportRecords(parseDelimited('Команда;Игра;Место;Киллы\nA;1;1;3\nB;1;2;1\nA;2;2;0\nB;3;1;4'));
  const g1 = recordsForGame(many.records, 1);
  assert.equal(g1.records.length, 2);
  assert.deepEqual(g1.otherGames, [2, 3]);
  assert.equal(recordsForGame(p.records, 4).records.length, 2);
});

test('Сопоставление: несопоставленные и дубли', () => {
  const p = buildImportRecords(parseDelimited('Команда;Место;Киллы\nRavens;1;3\nRavens BR;2;1\nНикто;3;0'));
  const res = matchImportRecords(p.records, (l) => (l.startsWith('Ravens') ? { teamId: 't1', confident: true } : null));
  assert.equal(res.rows.length, 1);
  assert.deepEqual(res.duplicates, ['Ravens BR']);
  assert.deepEqual(res.unmatched, ['Никто']);
});

test('Шаблон CSV для судьи', () => {
  const csv = buildTemplateCsv([{ tag: 'BR', name: 'Black; Ravens' }]);
  assert.ok(csv.startsWith('﻿Тег;Команда;Место;Киллы'));
  assert.ok(csv.includes('BR;"Black; Ravens";;'));
});

// Собираем настоящий .xlsx (zip с deflate) прямо в тесте
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content, 'utf8');
    const data = deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('xlsx: общие строки, inline-строки, пропуски колонок, первый лист по связям', () => {
  const file = zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Итоги" sheetId="1" r:id="rId7"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Type="ws" Target="worksheets/sheet3.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Команда</t></si><si><t>Место</t></si><si><r><t>Black </t></r><r><t>&amp; Ravens</t></r></si></sst>',
    'xl/worksheets/sheet3.xml':
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>1</v></c><c r="D2" t="inlineStr"><is><t>7</t></is></c></row></sheetData></worksheet>',
  });
  assert.deepEqual(readXlsxFirstSheet(file), [
    ['Команда', '', 'Место'],
    ['Black & Ravens', '', '1', '7'],
  ]);
  assert.equal(columnIndex('AB'), 27);
  assert.throws(() => readXlsxFirstSheet(Buffer.from('not a zip at all, definitely not')), XlsxError);
});

import { mergeOcrPasses } from '../../src/features/import/ocr-merge.ts';

test('Скриншот: два прохода — совпадения, расхождения, пропуски, проверки', () => {
  const merged = mergeOcrPasses(
    [
      { team: 'Black Ravens', place: 1, kills: 12 },
      { team: 'NOVA', place: 2, kills: 5 },
      { team: 'Iron Wolves', place: 2, kills: 99 },
    ],
    [
      { team: 'black ravens', place: 1, kills: 12 },
      { team: 'Nova', place: 3, kills: 5 },
      { team: 'Ghost', place: 4, kills: 0 },
    ],
    { maxKills: 40, maxPlace: 18 },
  );
  const by = new Map(merged.map((r) => [r.label, r]));
  assert.equal(by.get('Black Ravens')?.disputed, false);
  assert.match(by.get('NOVA')?.reason ?? '', /место: 2 или 3/);
  assert.match(by.get('Iron Wolves')?.reason ?? '', /второй проход.*киллы 99/);
  assert.match(by.get('Ghost')?.reason ?? '', /первый проход/);
  assert.match(by.get('NOVA')?.reason ?? '', /место 2 у нескольких/);
});
