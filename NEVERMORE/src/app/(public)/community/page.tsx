import type { Metadata } from 'next';
import Link from 'next/link';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { StateEmpty } from '@/components/states/StateEmpty';
import { uiButtonClass } from '@/components/ui/UiButton';
import { listPublicLfg } from '@/features/community/lfg.service';
import { getDict } from '@/lib/i18n/i18n.server';
import { getServerEnv } from '@/config/env.config';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  const t = getDict().community;
  return { title: t.title, description: t.hint };
}

/** Ссылка в Mini App на объявление (startapp=lfg_<id>); без Mini App — в чат с ботом. */
function appLink(postId: string | null): string {
  const env = getServerEnv();
  if (env.TMA_SHORT_NAME && env.APP_BASE_URL.startsWith('https://')) return `https://t.me/${env.TELEGRAM_BOT_USERNAME}/${env.TMA_SHORT_NAME}${postId ? `?startapp=lfg_${postId}` : ''}`;
  return `https://t.me/${env.TELEGRAM_BOT_USERNAME}`;
}

export default async function CommunityPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const raw = typeof searchParams.kind === 'string' ? searchParams.kind : '';
  const kind = raw === 'player' || raw === 'team' ? raw : null;
  const posts = await listPublicLfg({ kind, role: null });
  const t = getDict().community;
  const chip = (to: string, active: boolean, label: string) => (
    <Link
      href={to}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex min-h-10 items-center rounded-xl px-3.5 text-sm font-medium transition ${active ? 'bg-white text-bg' : 'bg-white/[0.03] text-muted ring-1 ring-inset ring-line hover:text-white'}`}
    >
      {label}
    </Link>
  );
  return (
    <div className="space-y-8">
      <UiPageHeader
        title={t.title}
        hint={t.hint}
        actions={
          <a href={appLink(null)} target="_blank" rel="noopener noreferrer" className={uiButtonClass('primary')}>
            {t.post}
          </a>
        }
      />
      <nav aria-label={t.title} className="flex flex-wrap gap-1.5">
        {chip('/community', kind === null, t.all)}
        {chip('/community?kind=player', kind === 'player', t.players)}
        {chip('/community?kind=team', kind === 'team', t.teams)}
      </nav>
      {posts.length === 0 ? (
        <StateEmpty title={t.empty} hint={t.emptyHint} />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {posts.map((p, i) => (
            <li key={p.id} className="nm-edge nm-row-in flex flex-col gap-3 rounded-card p-5 shadow-card" style={{ ['--i' as string]: Math.min(i, 12) }}>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className={`rounded-md px-2 py-0.5 font-semibold ${p.kind === 'team' ? 'bg-accent/15 text-accent-text' : 'bg-hi/10 text-hi'}`}>{p.kind === 'team' ? t.kindTeam : t.kindPlayer}</span>
                {p.teamName && <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-semibold">{p.teamName}</span>}
                {p.playersNeeded && <span className="rounded-md bg-white/[0.06] px-2 py-0.5">{t.need(p.playersNeeded)}</span>}
                {p.roles.map((r) => (
                  <span key={r} className="rounded-md bg-white/[0.06] px-2 py-0.5">
                    {t.roles[r] ?? r}
                  </span>
                ))}
                {p.device && <span className="rounded-md bg-white/[0.06] px-2 py-0.5">{t.devices[p.device] ?? p.device}</span>}
                <span className="rounded-md bg-white/[0.06] px-2 py-0.5 uppercase">{p.language}</span>
              </div>
              <h2 className="font-display text-2xl font-extrabold leading-tight">{p.title}</h2>
              {p.body && <p className="line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-white/75">{p.body}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
                <span className="text-xs text-muted">
                  {t.ago(p.createdAt)}
                  {p.responses ? ` · ${t.responses(p.responses)}` : ''}
                </span>
                <a href={appLink(p.id)} target="_blank" rel="noopener noreferrer" className={uiButtonClass('ghost', 'ml-auto min-h-10 px-3 text-sm')}>
                  {t.respond}
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
