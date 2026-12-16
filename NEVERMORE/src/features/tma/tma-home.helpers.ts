import type { CatalogPhase, PublicCatalogTournament } from '@/features/public/public-dto.mappers';

/** Главная Mini App: турниры разложены на «Идут / Ждут итогов / Прошедшие». */
export type TmaHomeTournament = {
  slug: string;
  title: string;
  cover: string | null;
  phase: CatalogPhase;
  prize: string | null;
  stage: string | null;
  nextStartAt: string | null;
  startsAt: string | null;
  slotsFilled: number;
  slotsCapacity: number;
};

export type TmaHomeBuckets = { active: TmaHomeTournament[]; awaiting: TmaHomeTournament[]; past: TmaHomeTournament[] };

const ACTIVE_ORDER: Partial<Record<CatalogPhase, number>> = { live: 0, registration: 1, upcoming: 2 };

export function toTmaHomeTournament(t: PublicCatalogTournament): TmaHomeTournament {
  return {
    slug: t.slug,
    title: t.title,
    cover: t.bannerUrl,
    phase: t.phase,
    prize: t.prizeText,
    stage: t.currentStage,
    nextStartAt: t.nextStartAt,
    startsAt: t.startsAt,
    slotsFilled: t.slotsFilled,
    slotsCapacity: t.slotsCapacity,
  };
}

export function bucketTournaments(list: readonly PublicCatalogTournament[], pastLimit = 10): TmaHomeBuckets {
  const items = list.map(toTmaHomeTournament);
  const active = items
    .filter((t) => t.phase in ACTIVE_ORDER)
    .sort((a, b) => ACTIVE_ORDER[a.phase]! - ACTIVE_ORDER[b.phase]! || (a.nextStartAt ?? a.startsAt ?? '9').localeCompare(b.nextStartAt ?? b.startsAt ?? '9'));
  const awaiting = items.filter((t) => t.phase === 'awaiting');
  const past = items
    .filter((t) => t.phase === 'finished')
    .sort((a, b) => (b.startsAt ?? '').localeCompare(a.startsAt ?? ''))
    .slice(0, pastLimit);
  return { active, awaiting, past };
}

/** Часы на главной: «ЧЧ:ММ» и подпись пояса в выбранном часовом поясе. */
export function clockParts(now: Date, timeZone?: string): { hh: string; mm: string; zone: string; date: string } {
  const tz = timeZone ?? undefined;
  const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', hour12: false, ...(tz ? { timeZone: tz } : {}) }).formatToParts(now);
  const hh = time.find((p) => p.type === 'hour')?.value ?? '00';
  const mm = time.find((p) => p.type === 'minute')?.value ?? '00';
  const date = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', ...(tz ? { timeZone: tz } : {}) }).format(now);
  let zone = tz ?? '';
  try {
    zone = new Intl.DateTimeFormat('ru-RU', { timeZoneName: 'short', ...(tz ? { timeZone: tz } : {}) }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? zone;
  } catch {
    // старые движки без timeZoneName
  }
  return { hh: hh === '24' ? '00' : hh, mm, zone, date };
}
