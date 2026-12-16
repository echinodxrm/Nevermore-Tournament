import Link from 'next/link';
import type { TournamentRecord } from '@/features/records/stage-records.service';

import { getDict } from '@/lib/i18n/i18n.server';

/** Рекорды стадии: три плитки «значение — что это — чьё», считаются по опубликованным играм. */
export function StageRecords({ records, streakTop }: { records: TournamentRecord[]; streakTop: number }) {
  if (records.length === 0) return null;
  const t = getDict();
  return (
    <ul aria-label={t.records.label} className="grid gap-2 sm:grid-cols-3">
      {records.map((r) => (
        <li key={r.metric} className="flex items-center gap-3 rounded-2xl border border-gold/20 bg-gold/[0.04] px-4 py-3">
          <span className="font-display text-4xl font-black leading-none text-gold tabular-nums">{Number.isInteger(r.value) ? r.value : r.value.toFixed(1)}</span>
          <span className="min-w-0 text-sm leading-tight">
            <span className="block text-muted">{t.records[r.metric](streakTop)}</span>
            {r.teamSlug ? (
              <Link href={`/teams/${r.teamSlug}`} className="block truncate font-semibold hover:text-accent-text">
                {r.teamName}
              </Link>
            ) : (
              <span className="block truncate font-semibold">{r.teamName}</span>
            )}
            {r.gameNumber && (
              <span className="block text-xs text-muted">
                {r.groupName ? `${r.groupName}, ` : ''}{t.common.game(r.gameNumber)}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
