import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { UiCopyButton } from '@/components/ui/UiCopyButton';
import { uiButtonClass } from '@/components/ui/UiButton';
import { getPublicTicket } from '@/features/tickets/ticket.service';
import { getDict, getLocale } from '@/lib/i18n/i18n.server';
import type { Locale } from '@/lib/i18n/dictionaries';

export const dynamic = 'force-dynamic';

function when(iso: string | null, locale: Locale): { date: string; time: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  const intl = locale === 'en' ? 'en-GB' : 'ru-RU';
  return {
    date: d.toLocaleDateString(intl, { day: 'numeric', month: 'long', weekday: 'short', timeZone: 'Europe/Moscow' }),
    time: d.toLocaleTimeString(intl, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }),
  };
}

function baseUrl(): string {
  const raw = process.env.APP_BASE_URL ?? '';
  return /^https?:\/\//.test(raw) ? raw.replace(/\/+$/, '') : '';
}

export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const t = await getPublicTicket(params.token).catch(() => null);
  const d = getDict();
  if (!t) return { title: d.ticket.notFound, robots: { index: false } };
  const w = when(t.startsAt, getLocale());
  const title = `${t.team.name} — ${t.groupName}, ${d.common.slot} ${t.slotNumber}`;
  const description = `${t.tournament.title} · ${t.stageName}${w ? ` · ${w.date}, ${w.time} ${d.msk}` : ''}`;
  // Картинка превью — opengraph-image.tsx рядом; страница не индексируется (личная ссылка)
  return { title, description, robots: { index: false, follow: false }, openGraph: { title, description, type: 'website' }, twitter: { card: 'summary_large_image', title, description } };
}

export default async function TicketPage({ params }: { params: { token: string } }) {
  const t = await getPublicTicket(params.token);
  if (!t) notFound();
  const d = getDict();
  const tt = d.ticket;
  const w = when(t.startsAt, getLocale());
  const url = `${baseUrl()}/ticket/${t.token}`;
  const shareText = `${t.team.name} — ${t.tournament.title}, ${t.stageName}, ${t.groupName}${w ? `, ${w.date} ${w.time} ${d.msk}` : ''}`;
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText)}`;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <article className="nm-edge relative isolate overflow-hidden rounded-[28px] shadow-lift">
        {t.tournament.bannerUrl && <img src={t.tournament.bannerUrl} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-30" />}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-bg/70 via-bg/90 to-bg" />
        <div aria-hidden className="absolute -right-24 -top-24 -z-10 h-72 w-72 rounded-full bg-accent/25 blur-[90px]" />

        <header className="flex flex-wrap items-start justify-between gap-4 p-6 md:p-8">
          <div className="min-w-0 space-y-1">
            <Link href={`/events/${t.tournament.slug}`} className="text-sm font-medium text-muted hover:text-white">
              {t.tournament.title}
            </Link>
            <h1 className="font-display text-display-md font-black leading-none">{t.groupName}</h1>
            <p className="text-sm text-white/70">{t.stageName}</p>
          </div>
          <div className="text-right">
            <div className="text-xs font-medium text-muted">{tt.slot}</div>
            <div className="font-display text-6xl font-black leading-none text-accent-text tabular-nums">{t.slotNumber}</div>
          </div>
        </header>

        {/* Линия отрыва билета */}
        <div aria-hidden className="relative mx-6 border-t-2 border-dashed border-white/15 md:mx-8">
          <span className="absolute -left-10 -top-4 h-8 w-8 rounded-full bg-bg md:-left-12" />
          <span className="absolute -right-10 -top-4 h-8 w-8 rounded-full bg-bg md:-right-12" />
        </div>

        <div className="grid gap-6 p-6 md:grid-cols-[1fr_auto] md:p-8">
          <div className="flex min-w-0 items-center gap-4">
            <TeamAvatar tag={t.team.tag} logoUrl={t.team.logoUrl} size={72} />
            <div className="min-w-0">
              <div className="font-display text-xl font-extrabold text-white/60">{t.team.tag}</div>
              <Link href={`/teams/${t.team.slug}`} className="block truncate font-display text-3xl font-black hover:text-accent-text">
                {t.team.name}
              </Link>
            </div>
          </div>
          <div className="md:text-right">
            {w ? (
              <>
                <div className="font-display text-5xl font-black leading-none tabular-nums">{w.time}</div>
                <div className="mt-1 text-sm text-muted">{w.date}, {tt.byMoscow}</div>
              </>
            ) : (
              <div className="text-sm text-muted">{tt.noTime}</div>
            )}
            {t.mapName && <div className="mt-1 text-sm text-white/70">{tt.map(t.mapName)}</div>}
          </div>
        </div>

        {t.roster.length > 0 && (
          <div className="border-t border-white/[0.06] px-6 py-5 md:px-8">
            <div className="mb-2 text-sm font-medium text-muted">{tt.roster}</div>
            <ul className="flex flex-wrap gap-2">
              {t.roster.map((n) => (
                <li key={n} className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-sm font-semibold">
                  {n}
                </li>
              ))}
            </ul>
          </div>
        )}
        <footer className="flex items-center justify-between border-t border-white/[0.06] px-6 py-4 text-xs text-muted md:px-8">
          <span className="font-display text-base font-black tracking-wide text-white/50">NEVERMORE</span>
          <span>{tt.lobbyNote}</span>
        </footer>
      </article>

      <div className="flex flex-wrap gap-2">
        <UiCopyButton value={url} label={tt.copy} doneLabel={tt.copied} />
        <a href={share} target="_blank" rel="noopener noreferrer" className={uiButtonClass('primary')}>
          {tt.share}
        </a>
      </div>
    </div>
  );
}
