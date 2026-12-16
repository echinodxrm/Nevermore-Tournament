import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_SYSTEM_PROMPT, buildAiUserPrompt, extractSvg, sanitizeSvg, verifySvg, type AiResultsData } from '../../src/features/results/results-ai-svg.helpers.ts';

const data: AiResultsData = {
  tournament: 'DIAMONDS & CO',
  stage: 'QF',
  group: 'A',
  gameNumber: 2,
  gamesPublished: 2,
  gamesTotal: 4,
  updated: false,
  winner: { name: 'HyperPower', tag: 'HP', points: 25, kills: 10 },
  records: [],
  rows: [
    { rank: 1, name: 'HyperPower', tag: 'HP', wwcd: 1, kills: 18, total: 42 },
    { rank: 2, name: 'Vortex <X>', tag: 'VX', wwcd: 0, kills: 9, total: 17.5 },
  ],
};
const head = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">';
const good = `${head}<defs><linearGradient id="g"><stop offset="0" stop-color="#E50F18"/></linearGradient></defs><rect width="1080" height="1350" fill="url(#g)"/><text>DIAMONDS &amp; CO</text><text>HyperPower</text><text>42</text><text>Vortex &lt;X&gt;</text><text>17.5</text></svg>`;

test('промпт: строгий формат SVG, данные целиком, без лишнего', () => {
  assert.ok(AI_SYSTEM_PROMPT.includes('viewBox="0 0 1080 1350"'));
  assert.ok(AI_SYSTEM_PROMPT.includes('Forbidden: <image>'));
  const p = buildAiUserPrompt({ ...data, rows: Array.from({ length: 30 }, (_, i) => ({ rank: i + 1, name: `T${i}`, tag: 'T', wwcd: 0, kills: 0, total: 30 - i })) });
  assert.ok(p.includes('"name": "T19"') && !p.includes('"name": "T20"'));
});

test('ответ модели: SVG вырезается из обёртки', () => {
  assert.equal(extractSvg('Вот:\n```svg\n' + good + '\n```'), good);
  assert.equal(extractSvg('нет картинки'), null);
});

test('очистка: только разрешённые теги, без ссылок, скриптов, событий и внешних url', () => {
  assert.deepEqual(sanitizeSvg(good), { ok: true, svg: good });
  const bad = (s: string) => sanitizeSvg(`${head}${s}</svg>`);
  assert.equal(bad('<script>alert(1)</script>').ok, false);
  assert.equal(bad('<image href="http://x/a.png"/>').ok, false);
  assert.equal(bad('<rect onload="x()"/>').ok, false);
  assert.equal(bad('<rect fill="url(http://x)"/>').ok, false);
  assert.equal(bad('<foreignObject/>').ok, false);
  assert.equal(bad('<use xlink:href="#a"/>').ok, false);
  assert.equal(sanitizeSvg('<svg viewBox="0 0 100 100"></svg>').ok, false);
  assert.equal(sanitizeSvg('<!DOCTYPE x [<!ENTITY a "b">]>' + good).ok, false);
});

test('сверка: все команды и очки на месте, иначе — что пропало', () => {
  assert.deepEqual(verifySvg(good, data), { ok: true });
  const wrong = good.replace('<text>42</text>', '<text>24</text>').replace('Vortex &lt;X&gt;', 'Vortex X');
  const r = verifySvg(wrong, data);
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(r.missing, ['HyperPower:42', 'Vortex <X>']);
});

test('быстрая картинка: ИИ выбирает только стиль, таблицу рисует шаблон с точными цифрами', async () => {
  const { buildResultsSvg, parseStyle, STYLE_SYSTEM_PROMPT, buildStyleUserPrompt, DEFAULT_STYLE } = await import('../../src/features/results/results-ai-template.ts');
  assert.ok(STYLE_SYSTEM_PROMPT.includes('ONE JSON object'));
  // В промпт стиля не уходят названия команд и очки — модели нечего «перепутать»
  const prompt = buildStyleUserPrompt(data, '#1D6AD0');
  assert.ok(!prompt.includes('HyperPower') && !prompt.includes('42'));
  // Светлый акцент (белый текст не читается), мусор и теги — отбрасываются
  assert.equal(parseStyle({ accent: '#FFFF00' }, '#E50F18').accent, '#E50F18');
  assert.equal(parseStyle({ accent: '#1D6AD0', headline: '<b>ИТОГИ</b>' }).headline, 'bИТОГИ/b');
  assert.deepEqual(parseStyle('нет json'), DEFAULT_STYLE);
  const svg = buildResultsSvg(data, parseStyle({ variant: 'bold', accent: '#1D6AD0', glow: '#0F2C55', headline: 'ИТОГИ ИГРЫ 2' }));
  assert.equal(sanitizeSvg(svg).ok, true);
  assert.deepEqual(verifySvg(svg, data), { ok: true });
  assert.ok(svg.includes('Vortex &lt;X&gt;') && !svg.includes('Vortex <X>'));
});
