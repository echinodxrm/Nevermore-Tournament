export type StageStatus = 'registration' | 'confirmation' | 'running' | 'finished';
export type GroupStatus = 'draft' | 'collecting' | 'confirming' | 'ready' | 'running' | 'finished';
export type MatchStatus = 'scheduled' | 'live' | 'finished' | 'postponed';
export type SlotSource = 'qualified' | 'manual' | 'replacement' | 'reserve';

export const STAGE_STATUSES: readonly StageStatus[] = ['registration', 'confirmation', 'running', 'finished'];
export const GROUP_STATUSES: readonly GroupStatus[] = ['draft', 'collecting', 'confirming', 'ready', 'running', 'finished'];
export const MATCH_STATUSES: readonly MatchStatus[] = ['scheduled', 'live', 'finished', 'postponed'];

/** Подсказки названий стадий (ТЗ 5B); можно ввести любое своё. */
export const STAGE_NAME_PRESETS = ['QUALIFICATIONS', '1/8', '1/4', '1/2', 'SEMI-FINAL', 'FINAL', 'GRAND FINAL'] as const;
export const MAP_PRESETS = ['Erangel', 'Miramar', 'Sanhok', 'Vikendi', 'Livik', 'Rondo', 'Karakin', 'Nusa'] as const;

/** Следующий шаг группы для кнопки быстрой панели («Завершить сбор» и т. п.). */
export const GROUP_NEXT_STEP: Record<GroupStatus, { to: GroupStatus; label: string } | null> = {
  draft: { to: 'collecting', label: 'Открыть сбор команд' },
  collecting: { to: 'confirming', label: 'Завершить сбор' },
  confirming: { to: 'ready', label: 'Готова к старту' },
  ready: { to: 'running', label: 'Начать игры' },
  running: { to: 'finished', label: 'Завершить группу' },
  finished: null,
};

export type PanelGroupSummary = {
  id: string;
  name: string;
  position: number;
  capacity: number;
  status: GroupStatus;
  startsAt: string | null;
  mapName: string | null;
  filled: number;
  confirmed: number;
  overCapacity: boolean;
};

export type PanelStage = {
  id: string;
  name: string;
  position: number;
  status: StageStatus;
  isFinal: boolean;
  mapPreset: string | null;
  gamesCount: number;
  gameIntervalMinutes: number;
  /** Длительность одной игры (из шаблона времени); null — не задана, показываем только старт. */
  gameMinutes: number | null;
  pointsSnapshotAt: string | null;
  /** Обложка стадии (из библиотеки «Шапок»); null — берётся шапка турнира */
  coverUrl: string | null;
  coverPath: string | null;
  /** Трансляция на странице турнира (финалы, ивенты) */
  streamUrl: string | null;
  streamEnabled: boolean;
  groups: PanelGroupSummary[];
  totals: { groups: number; filled: number; capacity: number };
};

export type PanelMatch = {
  id: string;
  gameNumber: number;
  startsAt: string | null;
  status: MatchStatus;
  mapName: string | null;
  resultsRevision: number;
  finalizedRevision: number | null;
  finalizedAt: string | null;
  finalizeCount: number;
};

/** Карты стадии из пресета «Erangel, Miramar, Sanhok» → карта n-й игры по кругу. */
export function mapsFromPreset(preset: string | null): string[] {
  if (!preset) return [];
  return preset
    .split(/[,;/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 40)
    .slice(0, 30);
}

export function mapForGame(preset: string | null, fallback: string | null, gameNumber: number): string | null {
  const maps = mapsFromPreset(preset);
  if (maps.length === 0) return fallback;
  return maps[(gameNumber - 1) % maps.length] ?? fallback;
}
