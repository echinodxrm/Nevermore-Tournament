/**
 * Ссылка на трансляцию → адрес встроенного плеера. Поддерживаются YouTube (видео, live,
 * shorts, youtu.be) и Twitch (канал). Остальное не встраивается — показывается ссылкой.
 * Чистый модуль без алиасов — покрыт unit-тестами.
 */
export type StreamEmbed = { provider: 'youtube' | 'twitch'; src: string; watchUrl: string } | { provider: 'link'; watchUrl: string };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function streamEmbed(url: string | null | undefined, siteHost: string): StreamEmbed | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0] ?? '';
    return YT_ID.test(id) ? yt(id) : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (v && YT_ID.test(v)) return yt(v);
    const m = /^\/(?:live|embed|shorts)\/([A-Za-z0-9_-]{11})/.exec(u.pathname);
    if (m) return yt(m[1] as string);
    return { provider: 'link', watchUrl: u.toString() };
  }
  if (host === 'twitch.tv') {
    const channel = u.pathname.split('/').filter(Boolean)[0] ?? '';
    if (/^[A-Za-z0-9_]{3,25}$/.test(channel) && !['videos', 'directory', 'p'].includes(channel)) {
      const parent = siteHost.split(':')[0] || 'localhost';
      return { provider: 'twitch', src: `https://player.twitch.tv/?channel=${channel.toLowerCase()}&parent=${encodeURIComponent(parent)}&muted=true`, watchUrl: `https://www.twitch.tv/${channel}` };
    }
  }
  return { provider: 'link', watchUrl: u.toString() };
}

function yt(id: string): StreamEmbed {
  return { provider: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0`, watchUrl: `https://www.youtube.com/watch?v=${id}` };
}
