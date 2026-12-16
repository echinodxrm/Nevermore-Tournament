/**
 * Журнал регистрации: события слотов (триггер group_slots → slot_events) и решений по
 * допуску (advancement_log) в одну ленту. Чистый модуль без алиасов — покрыт unit-тестами.
 */
export type JournalTone = 'ok' | 'info' | 'warn' | 'danger' | 'muted' | 'gold';

export type JournalEvent = {
  id: string;
  at: string;
  kind: string;
  label: string;
  tone: JournalTone;
  teamName: string | null;
  teamTag: string | null;
  captain: string | null;
  slot: number | null;
  where: string | null;
  note: string | null;
};

export type SlotEventRow = {
  id: number;
  created_at: string;
  kind: string;
  source: string | null;
  team_name: string | null;
  team_tag: string | null;
  captain: string | null;
  slot_number: number | null;
  group: string | null;
  stage: string | null;
};

export type AdvancementRow = {
  id: number;
  created_at: string;
  action: string;
  details: Record<string, unknown> | null;
  team_name: string | null;
  team_tag: string | null;
  stage: string | null;
  rolled_back: boolean;
};

const SLOT_KINDS: Record<string, { label: string; tone: JournalTone }> = {
  registered: { label: 'Регистрация', tone: 'info' },
  replaced: { label: 'Замена команды', tone: 'warn' },
  removed: { label: 'Снята со слота', tone: 'warn' },
  confirmed: { label: 'Подтверждение', tone: 'ok' },
  unconfirmed: { label: 'Подтверждение снято', tone: 'muted' },
  vip_on: { label: 'VIP', tone: 'gold' },
  vip_off: { label: 'VIP снят', tone: 'muted' },
};

// «registered» и «group_changed» из допуска дублируют события слотов — их не показываем
const ADVANCEMENT_KINDS: Record<string, { label: string; tone: JournalTone }> = {
  computed: { label: 'Расчёт допущенных', tone: 'info' },
  manual_added: { label: 'Допущена вручную', tone: 'ok' },
  removed: { label: 'Убрана из допущенных', tone: 'danger' },
  declined: { label: 'Отказ / снятие', tone: 'danger' },
  expired: { label: 'Не явилась (срок вышел)', tone: 'danger' },
  reserve_promoted: { label: 'Резерв получил место', tone: 'ok' },
  window_set: { label: 'Окно регистрации', tone: 'muted' },
  rolled_back: { label: 'Откат', tone: 'muted' },
};

const SOURCE_NOTE: Record<string, string> = { qualified: 'из прошлой стадии', reserve: 'из резерва', replacement: 'замена' };

export function buildJournal(slotRows: readonly SlotEventRow[], advRows: readonly AdvancementRow[], limit = 200): JournalEvent[] {
  const events: JournalEvent[] = [];
  for (const r of slotRows) {
    const k = SLOT_KINDS[r.kind];
    if (!k) continue;
    events.push({
      id: `s${r.id}`,
      at: r.created_at,
      kind: r.kind,
      label: k.label,
      tone: k.tone,
      teamName: r.team_name,
      teamTag: r.team_tag,
      captain: r.captain,
      slot: r.slot_number,
      where: [r.stage, r.group].filter(Boolean).join(' · ') || null,
      note: r.kind === 'registered' && r.source ? (SOURCE_NOTE[r.source] ?? null) : null,
    });
  }
  for (const r of advRows) {
    const k = ADVANCEMENT_KINDS[r.action];
    if (!k) continue;
    const count = typeof r.details?.count === 'number' ? r.details.count : null;
    events.push({
      id: `a${r.id}`,
      at: r.created_at,
      kind: `adv_${r.action}`,
      label: k.label,
      tone: r.rolled_back ? 'muted' : k.tone,
      teamName: r.team_name,
      teamTag: r.team_tag,
      captain: null,
      slot: null,
      where: r.stage,
      note: [count !== null ? `команд: ${count}` : null, r.rolled_back ? 'отменено' : null].filter(Boolean).join(', ') || null,
    });
  }
  return events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1)).slice(0, limit);
}

export const JOURNAL_FILTERS = [
  { value: 'all', label: 'Все' },
  { value: 'reg', label: 'Регистрации' },
  { value: 'confirm', label: 'Подтверждения' },
  { value: 'out', label: 'Снятия и отказы' },
] as const;
export type JournalFilter = (typeof JOURNAL_FILTERS)[number]['value'];

export function filterJournal(events: readonly JournalEvent[], filter: JournalFilter): JournalEvent[] {
  if (filter === 'all') return [...events];
  const sets: Record<Exclude<JournalFilter, 'all'>, string[]> = {
    reg: ['registered', 'replaced', 'adv_manual_added', 'adv_reserve_promoted'],
    confirm: ['confirmed', 'unconfirmed'],
    out: ['removed', 'adv_removed', 'adv_declined', 'adv_expired'],
  };
  return events.filter((e) => sets[filter].includes(e.kind));
}
