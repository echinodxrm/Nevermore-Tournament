import { bold, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { mskDayTime } from '../render/time.helpers.ts';

/**
 * Приглашение на регистрацию в стадию (E.4–E.6): группы с живой занятостью кнопками.
 * Сообщение перерисовывается при каждом нажатии — без новых сообщений.
 */
export type InviteGroup = { id: string; name: string; startsAt: string | null; capacity: number; filled: number };
export type InviteView = {
  qualificationId: string;
  status: 'admitted' | 'registered' | 'declined' | 'no_show' | 'replaced' | 'reserve';
  tournamentTitle: string;
  stageName: string;
  teamName: string;
  teamTag: string;
  deadline: string | null;
  currentGroupId: string | null;
  groups: InviteGroup[];
  miniAppUrl: string | null;
  ticketUrl: string | null;
};

type Button = { text: string; callback_data: string } | { text: string; url: string };

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }) : '—');

export function inviteText(v: InviteView): string {
  const head = [`🏆  ${bold(v.tournamentTitle)}`, `${bold(v.stageName)}  ·  ${escapeHtml(`[${v.teamTag}] ${v.teamName}`)}`];
  const current = v.groups.find((g) => g.id === v.currentGroupId);
  let body: string;
  if (v.status === 'registered') {
    body = `✅  Слот закреплён: ${bold(current?.name ?? 'группа')}, ${mskDayTime(current?.startsAt ?? null)}.\nДо дедлайна можно сменить группу или отказаться.`;
  } else if (v.status === 'admitted') body = 'Команда прошла в эту стадию.\nВыберите группу ниже — слот закрепится сразу.';
  else if (v.status === 'declined') body = 'Команда отказалась от этой стадии. Слот передан резерву.';
  else if (v.status === 'no_show') body = '⌛ Срок регистрации истёк — место передано резерву.';
  else body = 'Регистрация сейчас недоступна.';
  const lines = [...head, '', body];
  if (v.deadline && (v.status === 'admitted' || v.status === 'registered')) lines.push('', `⏰  Дедлайн: ${bold(mskDayTime(v.deadline))}`);
  return lines.join('\n');
}

export function inviteKeyboard(v: InviteView): Button[][] {
  if (v.status !== 'admitted' && v.status !== 'registered') return [[{ text: '🔄 Обновить', callback_data: `rs:${v.qualificationId}` }]];
  const rows: Button[][] = v.groups.slice(0, 12).map((g, i) => {
    const mine = g.id === v.currentGroupId;
    const full = g.filled >= g.capacity && !mine;
    return [{ text: `${mine ? '✅ ' : ''}${g.name} · ${g.filled}/${g.capacity} · ${time(g.startsAt)}${full ? ' · мест нет' : ''}`.slice(0, 64), callback_data: `rg:${v.qualificationId}:${i}` }];
  });
  if (v.status === 'registered' && v.ticketUrl) rows.push([{ text: '🎟 Билет команды', url: v.ticketUrl }]);
  if (v.miniAppUrl) rows.push([{ text: '📱 Открыть в приложении', url: v.miniAppUrl }]);
  rows.push([
    { text: '🔄 Обновить', callback_data: `rs:${v.qualificationId}` },
    { text: 'Не сможем сыграть', callback_data: `rd:${v.qualificationId}` },
  ]);
  return rows;
}

export function declineConfirmKeyboard(qid: string): Array<Array<{ text: string; callback_data: string }>> {
  return [[{ text: 'Да, отказаться', callback_data: `ry:${qid}` }, { text: 'Назад', callback_data: `rs:${qid}` }]];
}

export type RegCallback = { type: 'group'; qid: string; index: number } | { type: 'refresh'; qid: string } | { type: 'decline'; qid: string } | { type: 'decline_yes'; qid: string };

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export function decodeRegCallback(data: string | undefined): RegCallback | null {
  if (!data || data.length > 64) return null;
  let m = new RegExp(`^rg:(${UUID}):(\\d{1,2})$`).exec(data);
  if (m) return { type: 'group', qid: m[1] as string, index: Number(m[2]) };
  m = new RegExp(`^(rs|rd|ry):(${UUID})$`).exec(data);
  if (!m) return null;
  const qid = m[2] as string;
  return m[1] === 'rs' ? { type: 'refresh', qid } : m[1] === 'rd' ? { type: 'decline', qid } : { type: 'decline_yes', qid };
}

export const REG_ERRORS: Record<string, string> = {
  not_found: 'Приглашение не найдено',
  not_captain: 'Регистрировать команду может только её капитан',
  not_admitted: 'Команда сейчас не допущена к регистрации',
  window_closed: 'Регистрация закрыта',
  group_not_found: 'Группа не найдена',
  group_full: 'В этой группе мест нет — выберите другую',
  team_already_in_stage: 'Команда уже стоит в другой группе этой стадии',
  proof_required: 'Сначала нужен засчитанный пруф (/proof) — без него слот не занять',
};
