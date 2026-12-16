/**
 * Расчёт допущенных в следующую стадию (E.1–E.2). Чистая функция с тестами.
 *  - «топ-N из каждой группы»: первые N мест каждой группы; резерв — следующие места
 *    (сначала все N+1-е места по убыванию очков, затем N+2-е …);
 *  - «топ-N общей таблицы»: все команды стадии по TOTAL → WWCD → очки за места → киллы;
 *  - «вручную»: список пуст, организатор добавляет сам.
 * Одна команда попадает в список один раз (если сыграла в двух группах — лучший результат).
 */
export type GroupStanding = { groupId: string; rows: Array<{ teamId: string; rank: number; total: number; wwcd: number; placementPoints: number; elimPoints: number }> };
export type QualificationMode = 'top_per_group' | 'top_overall' | 'manual';
export type QualificationRow = { team_id: string; source_group_id: string; source_place: number; source_total: number; reserve_order?: number };

type Entry = GroupStanding['rows'][number] & { groupId: string };

const better = (a: Entry, b: Entry): number => b.total - a.total || b.wwcd - a.wwcd || b.placementPoints - a.placementPoints || b.elimPoints - a.elimPoints || a.rank - b.rank;

export function computeQualifications(groups: readonly GroupStanding[], mode: QualificationMode, count: number, reserveCount: number): QualificationRow[] {
  if (mode === 'manual') return [];
  const seen = new Set<string>();
  const out: QualificationRow[] = [];
  const push = (e: Entry, reserve?: number) => {
    if (seen.has(e.teamId)) return false;
    seen.add(e.teamId);
    out.push({ team_id: e.teamId, source_group_id: e.groupId, source_place: e.rank, source_total: e.total, ...(reserve !== undefined ? { reserve_order: reserve } : {}) });
    return true;
  };
  const all: Entry[] = groups.flatMap((g) => g.rows.map((r) => ({ ...r, groupId: g.groupId })));
  if (mode === 'top_overall') {
    const sorted = [...all].sort(better);
    let admitted = 0;
    let reserves = 0;
    for (const e of sorted) {
      if (admitted < count) {
        if (push(e)) admitted += 1;
      } else if (reserves < reserveCount) {
        if (push(e, reserves + 1)) reserves += 1;
      } else break;
    }
    return out;
  }
  // top_per_group: сначала допущенные (места 1..N каждой группы)
  for (const g of groups) for (const r of [...g.rows].sort((a, b) => a.rank - b.rank).slice(0, count)) push({ ...r, groupId: g.groupId });
  // резерв: по «ярусам» мест, внутри яруса — по очкам
  let reserves = 0;
  const maxRank = Math.max(0, ...all.map((e) => e.rank));
  for (let place = count + 1; place <= maxRank && reserves < reserveCount; place += 1) {
    const tier = all.filter((e) => e.rank === place).sort(better);
    for (const e of tier) {
      if (reserves >= reserveCount) break;
      if (push(e, reserves + 1)) reserves += 1;
    }
  }
  return out;
}
