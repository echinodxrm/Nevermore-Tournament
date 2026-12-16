import { bold, escapeHtml, fitLines } from '../telegram/telegram-html.helpers.ts';
import { fillTemplate } from '../templates/template.render.ts';
import { mskDayTime, mskTime } from './time.helpers.ts';

/**
 * Пост /teamlist (6.3): турнир, Date & Time (МСК), Stage, Group, пронумерованные слоты
 * «01. Entry» / «02. TEAM NAME | tag | @captain ✓ 👑». ✓ — участие подтверждено,
 * 👑 — команда прошла отбор из прошлой стадии, ⭐ — VIP. Весь пользовательский текст экранирован.
 * Если у организатора есть свои шаблоны (шапка, строка, пустой слот) — они заменяют стандартные.
 */
export type TeamlistSlot = {
  slotNumber: number;
  confirmed: boolean;
  qualified: boolean;
  vip?: boolean;
  team: { name: string; tag: string; captainUsername: string | null } | null;
};

export type TeamlistInput = {
  tournamentTitle: string;
  stageName: string;
  groupName: string;
  startsAt: string | null;
  capacity: number;
  slots: TeamlistSlot[];
  updatedAt: Date;
  /** Что показывать в стандартной строке: только название, +тег, +капитан */
  fields?: 'name' | 'name_tag' | 'name_tag_captain';
  templates?: { teamlist?: string; teamlist_row?: string; teamlist_empty?: string };
};

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

function rowParts(slot: TeamlistSlot, fields: TeamlistInput['fields']): string {
  const team = slot.team as NonNullable<TeamlistSlot['team']>;
  const parts = [escapeHtml(team.name)];
  if (fields !== 'name') parts.push(escapeHtml(team.tag));
  if ((fields ?? 'name_tag_captain') === 'name_tag_captain' && team.captainUsername) parts.push(`@${escapeHtml(team.captainUsername)}`);
  return parts.join(' | ');
}

export function renderTeamlist(input: TeamlistInput): string {
  const taken = input.slots.filter((s) => s.team);
  const confirmed = taken.filter((s) => s.confirmed).length;
  const byNumber = new Map(taken.map((s) => [s.slotNumber, s]));
  const maxNumber = Math.max(input.capacity, ...taken.map((s) => s.slotNumber));
  const over = taken.length > input.capacity;
  const t = input.templates ?? {};

  const lines: string[] = [];
  for (let n = 1; n <= maxNumber; n += 1) {
    const slot = byNumber.get(n);
    if (!slot?.team) {
      if (n <= input.capacity) lines.push(t.teamlist_empty ? fillTemplate('teamlist_empty', t.teamlist_empty, { n: pad(n) }) : `${pad(n)}. Entry`);
      continue;
    }
    if (t.teamlist_row) {
      lines.push(
        fillTemplate('teamlist_row', t.teamlist_row, {
          n: pad(n),
          team: escapeHtml(slot.team.name),
          tag: escapeHtml(slot.team.tag),
          captain: slot.team.captainUsername ? `@${escapeHtml(slot.team.captainUsername)}` : '',
          vip: slot.vip ? '⭐' : '',
          check: slot.confirmed ? '✓' : '',
          crown: slot.qualified ? '👑' : '',
        }),
      );
      continue;
    }
    const marks = `${slot.vip ? ' ⭐' : ''}${slot.confirmed ? ' ✓' : ''}${slot.qualified ? ' 👑' : ''}`;
    lines.push(`${pad(n)}. ${rowParts(slot, input.fields)}${marks}`);
  }
  const updated = escapeHtml(mskTime(input.updatedAt));

  if (t.teamlist) {
    // В своём шаблоне список подставляется целиком; длинный список обрезается по строкам
    const shell = fillTemplate('teamlist', t.teamlist, {
      tournament: escapeHtml(input.tournamentTitle),
      date: escapeHtml(mskDayTime(input.startsAt)),
      stage: escapeHtml(input.stageName),
      group: escapeHtml(input.groupName),
      filled: String(taken.length),
      capacity: String(input.capacity),
      confirmed: String(confirmed),
      updated,
      slots: '\u0000SLOTS\u0000',
    });
    const budget = 4096 - 120 - shell.length;
    const fitted = fitLines(lines, Math.max(200, budget));
    const list = fitted.dropped > 0 ? `${fitted.text}\n…и ещё ${fitted.dropped}` : fitted.text;
    return shell.replace('\u0000SLOTS\u0000', list);
  }

  const header = [
    `🏆 ${bold(input.tournamentTitle)}`,
    `📅 Date &amp; Time: ${escapeHtml(mskDayTime(input.startsAt))}`,
    `🎯 Stage: ${bold(input.stageName)}`,
    `👥 Group: ${bold(input.groupName)} · ${taken.length}/${input.capacity}${over ? ' ⚠️ перевес' : ''} · ✓ ${confirmed}`,
    '',
  ];
  const footer = ['', `<i>Обновлено ${updated} MSK</i>`];
  const fitted = fitLines([...header, ...lines], 4096 - 120);
  const tail = fitted.dropped > 0 ? [`…и ещё ${fitted.dropped}`] : [];
  return [fitted.text, ...tail, ...footer].join('\n');
}
