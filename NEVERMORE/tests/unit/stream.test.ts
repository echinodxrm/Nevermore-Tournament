import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamEmbed } from '../../src/features/stream/stream-embed.helpers.ts';

test('стрим: YouTube в разных видах, Twitch с parent, прочее — ссылкой', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}`, `https://youtube.com/live/${id}?si=1`, `https://m.youtube.com/shorts/${id}`]) {
    assert.deepEqual(streamEmbed(url, 'nevermore.skin'), { provider: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0`, watchUrl: `https://www.youtube.com/watch?v=${id}` });
  }
  assert.deepEqual(streamEmbed('https://www.twitch.tv/NeverMoreTV', 'nevermore.skin:443'), {
    provider: 'twitch',
    src: 'https://player.twitch.tv/?channel=nevermoretv&parent=nevermore.skin&muted=true',
    watchUrl: 'https://www.twitch.tv/NeverMoreTV',
  });
  assert.deepEqual(streamEmbed('https://vk.com/video-1_2', 'x'), { provider: 'link', watchUrl: 'https://vk.com/video-1_2' });
  assert.equal(streamEmbed('http://youtube.com/watch?v=' + id, 'x'), null);
  assert.equal(streamEmbed('javascript:alert(1)', 'x'), null);
  assert.equal(streamEmbed('', 'x'), null);
});
