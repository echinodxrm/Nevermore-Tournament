import { parseNewsBody, type Inline } from '@/features/news/news-body.parser';

/** Текст новости: только разрешённые элементы, без HTML из базы. */
function InlineText({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) =>
        n.type === 'bold' ? (
          <strong key={i} className="font-semibold text-white">
            {n.text}
          </strong>
        ) : n.type === 'link' ? (
          <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-accent-text underline decoration-accent/40 underline-offset-4 transition hover:decoration-accent">
            {n.text}
          </a>
        ) : (
          <span key={i}>{n.text}</span>
        ),
      )}
    </>
  );
}

export function NewsBody({ source }: { source: string }) {
  const blocks = parseNewsBody(source);
  return (
    <div className="space-y-5 text-[1.0625rem] leading-[1.75] text-white/85">
      {blocks.map((b, i) => {
        if (b.type === 'h')
          return (
            <h2 key={i} className="pt-4 font-display text-display-sm font-extrabold text-white">
              <InlineText nodes={b.inline} />
            </h2>
          );
        if (b.type === 'ul')
          return (
            <ul key={i} className="space-y-2 pl-1">
              {b.items.map((item, j) => (
                <li key={j} className="flex gap-3">
                  <span aria-hidden className="mt-[0.7em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  <span>
                    <InlineText nodes={item} />
                  </span>
                </li>
              ))}
            </ul>
          );
        return (
          <p key={i}>
            <InlineText nodes={b.inline} />
          </p>
        );
      })}
    </div>
  );
}
