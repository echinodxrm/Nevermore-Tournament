import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellText, fitText, presetLayout, renderTable, rowBoxes, type RenderCtx, type RenderRow } from '../../src/features/templates/table-renderer.ts';
import { layoutFitsImage, layoutFontIds, layoutSchema } from '../../src/features/templates/table-template.schema.ts';
import { checkFontBytes } from '../../src/lib/security/font-file.policy.ts';

/** Поддельный контекст: ширина текста = символы × кегль × 0.5, все вызовы записываются. */
function fakeCtx() {
  const calls: Array<{ op: string; args: unknown[]; font?: string }> = [];
  const ctx: RenderCtx<string> & { calls: typeof calls } = {
    calls,
    font: '10px x',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    textAlign: 'left',
    textBaseline: 'top',
    fillText(text, x, y) {
      calls.push({ op: 'text', args: [text, x, y], font: this.font });
    },
    measureText(text) {
      const size = Number(/(\d+)px/.exec(this.font)?.[1] ?? 10);
      return { width: text.length * size * 0.5 };
    },
    drawImage(image, x, y, w, h) {
      calls.push({ op: 'image', args: [image, x, y, w, h] });
    },
    fillRect(...a) {
      calls.push({ op: 'rect', args: a });
    },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
  };
  return ctx;
}

const row = (rank: number, team = `Team ${rank}`): RenderRow => ({ rank, team, tag: `T${rank}`, logoKey: null, wwcd: 0, placePts: 10.5, elimPts: 3, kills: 3, total: 13.5, games: 2, perGame: { 1: 7, 2: null } });

test('ячейки: место с нулём, дробные очки, игра без результата', () => {
  assert.equal(cellText('rank', row(3)), '03');
  assert.equal(cellText('total', row(1)), '13.5');
  assert.equal(cellText('team_tag', row(2)), '[T2] Team 2');
  assert.equal(cellText('game_1', row(1)), '7');
  assert.equal(cellText('game_2', row(1)), '—');
  assert.equal(cellText('game_9', row(1)), '—');
});

test('подгонка текста: уменьшает кегль, затем многоточие', () => {
  const ctx = fakeCtx();
  assert.deepEqual(fitText(ctx, 'ABCD', 100, 40, 700, 'f'), { size: 40, text: 'ABCD' });
  const shrunk = fitText(ctx, 'ABCDEFGH', 120, 40, 700, 'f');
  assert.equal(shrunk.text, 'ABCDEFGH');
  assert.ok(shrunk.size < 40 && shrunk.size >= 24);
  const cut = fitText(ctx, 'ОЧЕНЬ ДЛИННОЕ НАЗВАНИЕ КОМАНДЫ', 100, 40, 700, 'f');
  assert.ok(cut.text.endsWith('…') && cut.size === 24);
});

test('строк меньше, чем команд: лишние не вставляются и перечислены', () => {
  const layout = presetLayout('nevermore', '#E50F18', 8);
  const ctx = fakeCtx();
  const out = renderTable({ ctx, width: 1080, height: 1350, layout, background: null, logos: new Map(), rows: Array.from({ length: 11 }, (_, i) => row(11 - i)), texts: { title: 'Cup' }, family: () => 'f' });
  assert.equal(out.drawn, 8);
  assert.deepEqual(out.skippedRanks, [9, 10, 11]);
  const texts = ctx.calls.filter((c) => c.op === 'text').map((c) => c.args[0]);
  assert.ok(texts.includes('01') && texts.includes('08') && !texts.includes('09'), 'строки по месту, 9-е не нарисовано');
  assert.ok(texts.includes('CUP'), 'заголовок в верхнем регистре');
});

test('логотип вписывается с сохранением пропорций, без логотипа — плашка с тегом', () => {
  const layout = presetLayout('ice', '#4FC3F7', 8);
  const ctx = fakeCtx();
  const logos = new Map([['L1', { image: 'img', width: 200, height: 100 }]]);
  renderTable({ ctx, width: 1080, height: 1350, layout, background: null, logos, rows: [{ ...row(1), logoKey: 'L1' }, row(2)], texts: {}, family: () => 'f' });
  const img = ctx.calls.find((c) => c.op === 'image');
  assert.ok(img);
  const [, , , w, h] = img.args as [string, number, number, number, number];
  assert.ok(Math.abs(w / h - 2) < 0.001);
  assert.ok(ctx.calls.some((c) => c.op === 'text' && c.args[0] === 'T2'));
});

test('ровные строки и ручные отступы', () => {
  const l = presetLayout('gold', '#FFC107', 10);
  const even = rowBoxes(l);
  assert.equal(even.length, 10);
  assert.equal(even[1]?.top, l.rows.top + (l.rows.bottom - l.rows.top) / 10);
  const manual = rowBoxes({ ...l, rows: { top: 100, bottom: 400, count: 3, offsets: [100, 150, 300] } });
  assert.deepEqual(manual.map((b) => b.height), [50, 150, 100]);
});

test('схема разметки: границы, шрифты, лимиты', () => {
  const l = presetLayout('nevermore', '#E50F18', 16);
  assert.ok(layoutSchema.safeParse(l).success);
  assert.equal(layoutFitsImage(l, 1080, 1350), null);
  assert.match(layoutFitsImage(l, 600, 1350) ?? '', /правый край/);
  assert.equal(layoutSchema.safeParse({ ...l, rows: { ...l.rows, offsets: [1, 2] } }).success, false);
  assert.equal(layoutSchema.safeParse({ ...l, rows: { ...l.rows, bottom: l.rows.top } }).success, false);
  assert.equal(layoutSchema.safeParse({ ...l, columns: [{ ...l.columns[0], color: 'red' }] }).success, false);
  const fontId = '00000000-0000-4000-8000-000000000001';
  assert.deepEqual(layoutFontIds({ ...l, columns: [{ ...(l.columns[0] as (typeof l.columns)[number]), font: fontId }] }), [fontId]);
});

/** Минимальный TTF: таблицы cmap (формат 4, только ASCII) и name. */
function tinyFont(extraTag?: string): Uint8Array {
  const cmap = new DataView(new ArrayBuffer(4 + 8 + 16 + 4 * 2 * 4));
  cmap.setUint16(2, 1);
  cmap.setUint16(4, 3);
  cmap.setUint16(6, 1);
  cmap.setUint32(8, 12);
  const f = 12;
  cmap.setUint16(f, 4);
  cmap.setUint16(f + 6, 4); // segCountX2 = 2 сегмента
  const ends = f + 14;
  cmap.setUint16(ends, 0x7e);
  cmap.setUint16(ends + 2, 0xffff);
  const starts = ends + 4 + 2;
  cmap.setUint16(starts, 0x20);
  cmap.setUint16(starts + 2, 0xffff);
  const deltas = starts + 4;
  cmap.setUint16(deltas, 1);
  cmap.setUint16(deltas + 2, 1);
  const name = new DataView(new ArrayBuffer(6 + 12 + 2));
  name.setUint16(2, 1);
  name.setUint16(4, 18);
  name.setUint16(6, 3);
  name.setUint16(8, 1);
  name.setUint16(12, 1);
  name.setUint16(14, 2);
  name.setUint16(18, 'X'.charCodeAt(0));
  const tags = ['cmap', 'name', ...(extraTag ? [extraTag] : [])];
  const bodies = [new Uint8Array(cmap.buffer), new Uint8Array(name.buffer), ...(extraTag ? [new Uint8Array(4)] : [])];
  const headerLen = 12 + tags.length * 16;
  const total = headerLen + bodies.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x00010000);
  v.setUint16(4, tags.length);
  let offset = headerLen;
  tags.forEach((t, i) => {
    for (let k = 0; k < 4; k += 1) out[12 + i * 16 + k] = t.charCodeAt(k);
    v.setUint32(12 + i * 16 + 8, offset);
    v.setUint32(12 + i * 16 + 12, (bodies[i] as Uint8Array).length);
    out.set(bodies[i] as Uint8Array, offset);
    offset += (bodies[i] as Uint8Array).length;
  });
  return out;
}

test('шрифты: встроенный Inter принят, без кириллицы, вариативный и WOFF — нет', () => {
  const inter = checkFontBytes(new Uint8Array(readFileSync('public/fonts/inter/Inter-Black.otf')));
  assert.ok(inter.ok && inter.info.family === 'Inter' && inter.info.weight === 900 && inter.info.format === 'otf');
  const latin = checkFontBytes(tinyFont());
  assert.ok(!latin.ok && /кириллиц/.test(latin.error));
  const variable = checkFontBytes(tinyFont('fvar'));
  assert.ok(!variable.ok && /Вариативный/.test(variable.error));
  assert.ok(!checkFontBytes(new TextEncoder().encode('wOF2xxxxxxxxxxxx')).ok);
  assert.ok(!checkFontBytes(new TextEncoder().encode('<svg></svg>')).ok);
  const broken = tinyFont();
  new DataView(broken.buffer).setUint32(12 + 8, 999999);
  assert.ok(!checkFontBytes(broken).ok, 'смещение таблицы за пределами файла');
});

test('редактор: привязка к ближайшей направляющей и ровные строки', async () => {
  const { snap, evenOffsets, verticalGuides, sampleRows } = await import('../../src/features/templates/template-editor.helpers.ts');
  assert.deepEqual(snap(103, [0, 100, 110], 6), { value: 100, guide: 100 });
  assert.deepEqual(snap(108, [0, 100, 110], 6), { value: 110, guide: 110 });
  assert.deepEqual(snap(150, [0, 100], 6), { value: 150, guide: null });
  assert.deepEqual(evenOffsets(100, 400, 3), [100, 200, 300]);
  const l = presetLayout('nevermore', '#E50F18', 8);
  const g = verticalGuides(l, 1080, l.columns[0]?.id ?? null);
  assert.ok(g.includes(540) && !g.includes(l.columns[0]?.x ?? -1));
  assert.equal(sampleRows(20).length, 20);
});
