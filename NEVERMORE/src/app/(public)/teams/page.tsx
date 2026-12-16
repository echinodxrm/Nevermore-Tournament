import type { Metadata } from 'next';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { UiSpotlightLink } from '@/components/ui/UiSpotlightLink';
import { StateEmpty } from '@/components/states/StateEmpty';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { getDict } from '@/lib/i18n/i18n.server';
import Link from 'next/link';
import { uiButtonClass } from '@/components/ui/UiButton';
import { listPublicTeams } from '@/features/public/public-data.service';

export const dynamic = 'force-dynamic';
export function generateMetadata(): Metadata {
  return { title: getDict().teams.title };
}

export default async function TeamsPage() {
  const teams = await listPublicTeams();
  const d = getDict();
  return (
    <div className="space-y-8">
      <UiPageHeader
        title={d.teams.title}
        hint={d.teams.hint}
        actions={
          <Link href="/community" className={uiButtonClass('ghost')}>
            {d.community.nav}
          </Link>
        }
      />
      {teams.length === 0 ? (
        <StateEmpty title={d.teams.empty} hint={d.teams.emptyHint} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((t) => (
            <UiSpotlightLink
              key={t.slug}
              href={`/teams/${t.slug}`}
              className="group nm-edge flex items-center gap-4 rounded-card p-4 shadow-card transition duration-300 hover:-translate-y-0.5 hover:shadow-lift"
            >
              <TeamAvatar tag={t.tag} logoUrl={t.logoUrl} size={52} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-display text-xl font-extrabold leading-tight tracking-tight">{t.name}</div>
                <div className="mt-0.5 flex gap-3 text-sm text-muted">
                  <span className="font-semibold text-white/70">{t.tag}</span>
                  <span>{d.common.tournaments(t.tournamentsCount)}</span>
                </div>
              </div>
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4 shrink-0 text-muted transition duration-300 group-hover:translate-x-1 group-hover:text-white">
                <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </UiSpotlightLink>
          ))}
        </div>
      )}
    </div>
  );
}
