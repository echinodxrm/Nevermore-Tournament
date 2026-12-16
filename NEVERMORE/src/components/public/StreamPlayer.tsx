import { streamEmbed } from '@/features/stream/stream-embed.helpers';

/** Плеер трансляции стадии (YouTube без cookie / Twitch); остальные ссылки — кнопкой. */
export function StreamPlayer({ url, stageName, siteHost, title, openLabel }: { url: string; stageName: string; siteHost: string; title: string; openLabel: string }) {
  const embed = streamEmbed(url, siteHost);
  if (!embed) return null;
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="relative flex h-2.5 w-2.5" aria-hidden>
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent" />
        </span>
        <h2 className="nm-h2">
          {title} · {stageName}
        </h2>
      </div>
      {embed.provider === 'link' ? (
        <a href={embed.watchUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-2xl bg-accent px-5 font-semibold text-white">
          {openLabel}
        </a>
      ) : (
        <div className="nm-edge relative aspect-video overflow-hidden rounded-[24px] border border-line bg-black shadow-lift">
          <iframe
            src={embed.src}
            title={`${title}: ${stageName}`}
            className="absolute inset-0 h-full w-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}
    </section>
  );
}
