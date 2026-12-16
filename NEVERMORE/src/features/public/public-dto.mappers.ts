/**
 * SEC-18. Публичный слой: функции явно перечисляют допустимые поля.
 * Сюда никогда не попадают: owner_id, контакты капитанов, @username, Telegram ID, PUBG ID,
 * токены билетов, пароли и ID лобби, заметки организатора, черновики и скрытые турниры.
 * Модуль без зависимостей от Next/Supabase — покрыт автотестом на запрещённые поля.
 */
export type TournamentStatus = 'upcoming' | 'live' | 'finished';
export type StageStatus = 'registration' | 'confirmation' | 'running' | 'finished';
export type GroupStatus = 'draft' | 'collecting' | 'confirming' | 'ready' | 'running' | 'finished';
export type MatchStatus = 'scheduled' | 'live' | 'finished' | 'postponed';

export type TournamentRowForPublic = {
  id: string;
  slug: string;
  title: string;
  description: string;
  banner_path: string | null;
  publish_status: 'draft' | 'published';
  is_visible: boolean;
  status: TournamentStatus;
  starts_at: string | null;
  ends_at: string | null;
  prize_text: string | null;
  format_text: string | null;
  organizer_url?: string | null;
  [extra: string]: unknown;
};

export type TeamRowForPublic = {
  id: string;
  slug: string;
  name: string;
  tag: string;
  logo_path: string | null;
  [extra: string]: unknown;
};

export type SlotRowForPublic = {
  slot_number: number;
  confirmed_at: string | null;
  teams: TeamRowForPublic | null;
  [extra: string]: unknown;
};

export type GroupRowForPublic = {
  id: string;
  name: string;
  position: number;
  capacity: number;
  status: GroupStatus;
  starts_at: string | null;
  map_name: string | null;
  group_slots?: SlotRowForPublic[] | null;
  [extra: string]: unknown;
};

export type StageRowForPublic = {
  id: string;
  name: string;
  position: number;
  status: StageStatus;
  is_final: boolean;
  games_count: number;
  stream_url?: string | null;
  stream_enabled?: boolean;
  groups?: GroupRowForPublic[] | null;
  [extra: string]: unknown;
};

export type MatchRowForPublic = {
  id: string;
  starts_at: string | null;
  status: MatchStatus;
  map_name: string | null;
  game_number: number;
  tournaments: { slug: string; title: string; publish_status: string; is_visible: boolean; [extra: string]: unknown } | null;
  stages: { name: string; [extra: string]: unknown } | null;
  groups: { name: string; [extra: string]: unknown } | null;
  [extra: string]: unknown;
};

export type PublicTeamRef = { slug: string; name: string; tag: string; logoUrl: string | null };

export type PublicTournament = {
  id: string;
  slug: string;
  title: string;
  description: string;
  bannerUrl: string | null;
  status: TournamentStatus;
  startsAt: string | null;
  endsAt: string | null;
  prizeText: string | null;
  formatText: string | null;
  teamsCount: number;
  /** Канал/чат организатора (t.me) */
  organizerUrl: string | null;
};

export type PublicSlot = { slotNumber: number; confirmed: boolean; team: PublicTeamRef | null };

export type PublicGroup = {
  id: string;
  name: string;
  status: GroupStatus;
  startsAt: string | null;
  mapName: string | null;
  capacity: number;
  filled: number;
  /** Перевес: команд больше ориентира вместимости (решение владельца, лимит не жёсткий). */
  overCapacity: boolean;
  slots: PublicSlot[];
};

export type PublicStage = {
  id: string;
  name: string;
  status: StageStatus;
  isFinal: boolean;
  gamesCount: number;
  /** Ссылка на трансляцию, если стрим включён у стадии */
  streamUrl: string | null;
  groups: PublicGroup[];
};

export type PublicMatch = {
  id: string;
  startsAt: string;
  status: MatchStatus;
  mapName: string | null;
  gameNumber: number;
  tournamentSlug: string;
  tournamentTitle: string;
  stageName: string;
  groupName: string;
};

export type PublicTeam = PublicTeamRef & { tournamentsCount: number };

export type PublicStandingRow = {
  rank: number;
  team: PublicTeamRef;
  games: number;
  wwcd: number;
  placementPoints: number;
  elimPoints: number;
  kills: number;
  total: number;
  /** Прогноз очков к концу стадии; null — прогноза нет (стадия доиграна или игр ещё не было) */
  projected: number | null;
};

/** Таблица группы для зрителей: только опубликованные игры (5C). */
export type PublicStandings = {
  gamesPublished: number;
  /** Хотя бы одна игра опубликована повторно после исправления — пометка «обновлено». */
  updated: boolean;
  /** Сколько игр у группы всего по настройке стадии — для «Набрано сейчас / Прогноз к концу стадии» */
  gamesTotal: number;
  rows: PublicStandingRow[];
};

export type PublicPointsRule = { placement: string; killPoints: number; tiebreak: string; provisional: boolean };

/** Строка расчёта (standings.calculator) с внутренними полями: id команды, ручной порядок, ничьи. */
export type StandingRowForPublic = {
  teamId: string;
  rank: number;
  games: number;
  wwcd: number;
  placementPoints: number;
  elimPoints: number;
  kills: number;
  total: number;
  [extra: string]: unknown;
};

export type StorageUrlBuilder = (path: string | null) => string | null;

export function isPubliclyVisible(row: { publish_status: string; is_visible: boolean }): boolean {
  return row.publish_status === 'published' && row.is_visible === true;
}

export function toPublicTeamRef(row: TeamRowForPublic, url: StorageUrlBuilder): PublicTeamRef {
  return { slug: row.slug, name: row.name, tag: row.tag, logoUrl: url(row.logo_path) };
}

export function toPublicTournament(row: TournamentRowForPublic, teamsCount: number, url: StorageUrlBuilder): PublicTournament | null {
  if (!isPubliclyVisible(row)) return null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    bannerUrl: url(row.banner_path),
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    prizeText: row.prize_text,
    formatText: row.format_text,
    teamsCount,
    organizerUrl: typeof row.organizer_url === 'string' && /^https:\/\/t\.me\//.test(row.organizer_url) ? row.organizer_url : null,
  };
}

/** Фаза турнира в каталоге (фильтры). awaiting — группа уже сыграла, а итогов ещё нет («Ждут итогов»). */
export type CatalogPhase = 'registration' | 'upcoming' | 'live' | 'awaiting' | 'finished';

/** Сколько после старта группы ждать до «ждут итогов»: игры по ~35 минут. */
export const GAME_SLOT_MINUTES = 35;
/** Дольше двух суток «ждут итогов» не показываем: группу просто не отметили «Сыграна». */
export const AWAITING_WINDOW_MS = 48 * 3_600_000;

export type PublicCatalogTournament = PublicTournament & {
  phase: CatalogPhase;
  /** Текущая (первая недоигранная) стадия; для завершённых — последняя */
  currentStage: string | null;
  stageNames: string[];
  /** Ближайший старт группы в будущем */
  nextStartAt: string | null;
  slotsFilled: number;
  slotsCapacity: number;
};

export function catalogDetails(
  status: TournamentStatus,
  stages: readonly StageRowForPublic[],
  now: Date,
): Omit<PublicCatalogTournament, keyof PublicTournament> {
  const sorted = [...stages].sort((a, b) => a.position - b.position);
  const open = sorted.some((st) => st.status === 'registration' || st.status === 'confirmation');
  // Группа с командами сыграла все игры (по времени), а статус «Сыграна» не выставлен — итоги ещё ждут
  const awaiting =
    status !== 'finished' &&
    sorted.some((st) =>
      (st.groups ?? []).some(
        (g) =>
          g.status !== 'finished' &&
          !!g.starts_at &&
          (g.group_slots ?? []).some((x) => x.teams) &&
          ((end) => end < now.getTime() && now.getTime() - end < AWAITING_WINDOW_MS)(new Date(g.starts_at).getTime() + Math.max(st.games_count, 1) * GAME_SLOT_MINUTES * 60_000),
      ),
    );
  const phase: CatalogPhase = status === 'finished' ? 'finished' : awaiting ? 'awaiting' : status === 'live' ? 'live' : open ? 'registration' : 'upcoming';
  const current = sorted.find((st) => st.status !== 'finished') ?? sorted[sorted.length - 1] ?? null;
  let nextStartAt: string | null = null;
  let slotsFilled = 0;
  let slotsCapacity = 0;
  for (const st of sorted) {
    for (const g of st.groups ?? []) {
      if (g.starts_at && new Date(g.starts_at).getTime() > now.getTime() && (nextStartAt === null || g.starts_at < nextStartAt)) nextStartAt = g.starts_at;
      if (current && st.id === current.id) {
        slotsCapacity += g.capacity;
        slotsFilled += (g.group_slots ?? []).filter((x) => x.teams).length;
      }
    }
  }
  return { phase, currentStage: current?.name ?? null, stageNames: [...new Set(sorted.map((st) => st.name))], nextStartAt, slotsFilled, slotsCapacity };
}

export function toPublicCatalogTournament(
  row: TournamentRowForPublic & { stages?: StageRowForPublic[] | null },
  url: StorageUrlBuilder,
  now: Date,
): PublicCatalogTournament | null {
  const base = toPublicTournament(row, countDistinctTeams(row.stages ?? []), url);
  if (!base) return null;
  return { ...base, ...catalogDetails(row.status, row.stages ?? [], now) };
}

export function toPublicGroup(row: GroupRowForPublic, url: StorageUrlBuilder): PublicGroup {
  const slots = [...(row.group_slots ?? [])]
    .sort((a, b) => a.slot_number - b.slot_number)
    .map((s) => ({
      slotNumber: s.slot_number,
      confirmed: s.confirmed_at !== null,
      team: s.teams ? toPublicTeamRef(s.teams, url) : null,
    }));
  const filled = slots.filter((s) => s.team !== null).length;
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    startsAt: row.starts_at,
    mapName: row.map_name,
    capacity: row.capacity,
    filled,
    overCapacity: filled > row.capacity,
    slots,
  };
}

export function toPublicStage(row: StageRowForPublic, url: StorageUrlBuilder): PublicStage {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    isFinal: row.is_final,
    gamesCount: row.games_count,
    streamUrl: row.stream_enabled && row.stream_url ? row.stream_url : null,
    groups: [...(row.groups ?? [])].sort((a, b) => a.position - b.position).map((g) => toPublicGroup(g, url)),
  };
}

export function toPublicMatch(row: MatchRowForPublic): PublicMatch | null {
  if (!row.tournaments || !isPubliclyVisible(row.tournaments) || !row.starts_at) return null;
  return {
    id: row.id,
    startsAt: row.starts_at,
    status: row.status,
    mapName: row.map_name,
    gameNumber: row.game_number,
    tournamentSlug: row.tournaments.slug,
    tournamentTitle: row.tournaments.title,
    stageName: row.stages?.name ?? '',
    groupName: row.groups?.name ?? '',
  };
}

/**
 * В публичную таблицу попадают только команды, которые есть в библиотеке; внутренние id,
 * отметки ничьих и ручной порядок судьи наружу не выходят.
 */
export function toPublicStandings(
  input: {
    rows: readonly StandingRowForPublic[];
    gamesPublished: number;
    updated: boolean;
    gamesTotal?: number;
    /** Прогноз по id команды (считается stage-forecast.calculator); сами id наружу не выходят */
    projected?: ReadonlyMap<string, number>;
  },
  teams: ReadonlyMap<string, TeamRowForPublic>,
  url: StorageUrlBuilder,
): PublicStandings {
  const rows: PublicStandingRow[] = [];
  for (const r of input.rows) {
    const team = teams.get(r.teamId);
    if (!team) continue;
    rows.push({
      rank: rows.length + 1,
      team: toPublicTeamRef(team, url),
      games: r.games,
      wwcd: r.wwcd,
      placementPoints: r.placementPoints,
      elimPoints: r.elimPoints,
      kills: r.kills,
      total: r.total,
      projected: input.projected?.get(r.teamId) ?? null,
    });
  }
  return { gamesPublished: input.gamesPublished, updated: input.updated, gamesTotal: Math.max(input.gamesTotal ?? 0, input.gamesPublished), rows };
}

export function countDistinctTeams(stages: StageRowForPublic[]): number {
  const ids = new Set<string>();
  for (const stage of stages) for (const group of stage.groups ?? []) for (const slot of group.group_slots ?? []) if (slot.teams) ids.add(slot.teams.slug);
  return ids.size;
}

/** Ключи, которых не должно быть ни в одном публичном ответе (используется автотестом и в dev-проверке). */
export const FORBIDDEN_PUBLIC_KEYS = [
  'owner_id',
  'ownerId',
  'created_by',
  'createdBy',
  'telegram_user_id',
  'telegramUserId',
  'username',
  'captain',
  'captains',
  'team_captains',
  'pubg_id',
  'pubgId',
  'password',
  'password_hash',
  'room_id',
  'room_password',
  'ticket_token',
  'ticketToken',
  'token_hash',
  'note',
  'publish_status',
  'is_visible',
  'manual_order',
  'manualOrder',
  'added_by',
  'addedBy',
  'results_note',
  'teamId',
  'team_id',
] as const;

export function findForbiddenKeys(value: unknown, path = '$'): string[] {
  if (value === null || typeof value !== 'object') return [];
  const found: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => found.push(...findForbiddenKeys(v, `${path}[${i}]`)));
    return found;
  }
  for (const [key, v] of Object.entries(value)) {
    if ((FORBIDDEN_PUBLIC_KEYS as readonly string[]).includes(key)) found.push(`${path}.${key}`);
    found.push(...findForbiddenKeys(v, `${path}.${key}`));
  }
  return found;
}
