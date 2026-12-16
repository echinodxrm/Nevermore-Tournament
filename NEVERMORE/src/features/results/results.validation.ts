import type { GameResultRow } from '@/features/results/standings.calculator';

/**
 * Валидация ввода результатов игры (5C) — те же правила, что в RPC save_game_results,
 * но с ошибками по строкам для подсветки в интерфейсе. Сервер всё равно перепроверяет.
 *  - каждая команда группы присутствует: сыграла (место + киллы) или «не играла»;
 *  - места сыгравших уникальны и лежат в 1..N, где N — число сыгравших;
 *  - киллы — целые от 0 до разумного максимума турнира.
 */
export type DraftResultRow = {
  teamId: string;
  place: string | number | null;
  kills: string | number | null;
  absent: boolean;
};

export type RowErrors = Record<string, { place?: string; kills?: string }>;

export type ValidationResult =
  | { ok: true; rows: GameResultRow[] }
  | { ok: false; rowErrors: RowErrors; formError: string | null };

function toInt(value: string | number | null): number | null {
  if (value === null) return null;
  if (typeof value === 'number') return Number.isInteger(value) ? value : Number.NaN;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  return /^-?\d{1,4}$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

export function validateGameRows(
  rows: readonly DraftResultRow[],
  options: { requiredTeamIds: readonly string[]; maxTeamKills: number },
): ValidationResult {
  const rowErrors: RowErrors = {};
  const setError = (teamId: string, field: 'place' | 'kills', message: string) => {
    rowErrors[teamId] = { ...rowErrors[teamId], [field]: message };
  };

  const seenTeams = new Set<string>();
  for (const row of rows) {
    if (seenTeams.has(row.teamId)) return { ok: false, rowErrors: {}, formError: 'Команда указана дважды' };
    seenTeams.add(row.teamId);
  }
  const missing = options.requiredTeamIds.filter((id) => !seenTeams.has(id));
  if (missing.length > 0) {
    return { ok: false, rowErrors: {}, formError: `Нет строк для ${missing.length} команд группы — обновите страницу` };
  }

  const played = rows.filter((r) => !r.absent);
  if (played.length === 0) return { ok: false, rowErrors: {}, formError: 'Заполните хотя бы одну команду или отметьте игру позже' };
  const maxPlace = played.length;

  const parsed: GameResultRow[] = [];
  const placeOwners = new Map<number, string[]>();
  for (const row of rows) {
    if (row.absent) {
      parsed.push({ teamId: row.teamId, place: null, kills: 0, absent: true });
      continue;
    }
    const place = toInt(row.place);
    const kills = toInt(row.kills);
    if (place === null) setError(row.teamId, 'place', 'Укажите место');
    else if (Number.isNaN(place) || place < 1 || place > maxPlace) setError(row.teamId, 'place', `Место от 1 до ${maxPlace}`);
    else placeOwners.set(place, [...(placeOwners.get(place) ?? []), row.teamId]);

    if (kills === null) setError(row.teamId, 'kills', 'Укажите киллы (0, если не было)');
    else if (Number.isNaN(kills) || kills < 0) setError(row.teamId, 'kills', 'Целое число от 0');
    else if (kills > options.maxTeamKills) setError(row.teamId, 'kills', `Не больше ${options.maxTeamKills}`);

    parsed.push({ teamId: row.teamId, place: place ?? null, kills: kills ?? 0, absent: false });
  }
  for (const [place, owners] of placeOwners) {
    if (owners.length > 1) for (const teamId of owners) setError(teamId, 'place', `Место ${place} занято дважды`);
  }

  if (Object.keys(rowErrors).length > 0) {
    const count = Object.keys(rowErrors).length;
    return { ok: false, rowErrors, formError: `Исправьте ${count} ${count === 1 ? 'строку' : count < 5 ? 'строки' : 'строк'}` };
  }
  return { ok: true, rows: parsed };
}

/** Коды ошибок RPC save_game_results → понятный текст. */
export const SAVE_RESULTS_ERRORS: Record<string, string> = {
  invalid_input: 'Неверный формат данных',
  match_not_found: 'Игра не найдена',
  revision_conflict: 'Результаты уже изменил кто-то другой. Обновите страницу: ваш ввод сохранён в черновике',
  empty: 'Заполните хотя бы одну команду',
  duplicate_team: 'Команда указана дважды',
  invalid_kills: 'Киллы вне допустимого диапазона',
  invalid_place: 'Места должны идти от 1 до числа сыгравших команд',
  duplicate_place: 'Одно место у двух команд',
  missing_teams: 'В группе есть команды без строки результата — обновите страницу',
  unknown_team: 'В результатах команда, которой нет в группе',
};
