import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkImageBytes, checkImageDimensions, detectImageKind } from '../../src/lib/security/image-upload.policy.ts';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const GIF = new TextEncoder().encode('GIF89a......');

test('тип определяется по сигнатуре, а не по имени файла', () => {
  assert.equal(detectImageKind(PNG), 'png');
  assert.equal(detectImageKind(JPEG), 'jpeg');
  assert.equal(detectImageKind(WEBP), 'webp');
  assert.equal(detectImageKind(SVG), null);
  assert.equal(detectImageKind(GIF), null);
  assert.equal(detectImageKind(new Uint8Array()), null);
});

test('SVG и пустые файлы отклоняются, лимит размера соблюдается', () => {
  assert.equal(checkImageBytes(SVG, 'team_logo').ok, false);
  assert.equal(checkImageBytes(new Uint8Array(), 'team_logo').ok, false);
  const big = new Uint8Array(3 * 1024 * 1024 + 1);
  big.set(PNG);
  assert.equal(checkImageBytes(big, 'team_logo').ok, false);
  assert.equal(checkImageBytes(big, 'tournament_banner').ok, true, 'баннер до 5 МБ');
});

test('разрешение: минимум, максимум и площадь', () => {
  assert.equal(checkImageDimensions(512, 512, 'team_logo').ok, true);
  assert.equal(checkImageDimensions(32, 512, 'team_logo').ok, false);
  assert.equal(checkImageDimensions(7000, 100, 'team_logo').ok, false);
  assert.equal(checkImageDimensions(6000, 6000, 'team_logo').ok, false, 'площадь больше 25 Мп');
  assert.equal(checkImageDimensions(1920, 1080, 'tournament_banner').ok, true);
  assert.equal(checkImageDimensions(Number.NaN, 10, 'tournament_banner').ok, false);
});
