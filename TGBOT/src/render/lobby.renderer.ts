import { bold, code, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { fillTemplate } from '../templates/template.render.ts';
import { mskDayTime } from './time.helpers.ts';

/**
 * Сообщение /id (6.4): Room ID и пароль моноширинным текстом — копируются одним касанием.
 * Пароль приходит из защищённой таблицы в момент отправки и нигде больше не сохраняется.
 */
export type LobbyInput = {
  tournamentTitle: string;
  stageName: string;
  groupName: string;
  gameNumber: number;
  mapName: string | null;
  startsAt: string | null;
  roomId: string;
  password: string | null;
  autoDeleteMinutes: number | null;
  /** Свой шаблон организатора (HTML с подстановками) */
  template?: string | null;
};

export function renderLobby(input: LobbyInput): string {
  if (input.template) {
    return fillTemplate('lobby', input.template, {
      tournament: escapeHtml(input.tournamentTitle),
      stage: escapeHtml(input.stageName),
      group: escapeHtml(input.groupName),
      game: String(input.gameNumber),
      map: escapeHtml(input.mapName ?? ''),
      time: escapeHtml(mskDayTime(input.startsAt)),
      id: code(input.roomId),
      password: input.password ? code(input.password) : '<i>без пароля</i>',
    });
  }
  const lines = [
    `🎮 ${bold(input.tournamentTitle)}`,
    `${escapeHtml(input.stageName)} · ${bold(input.groupName)} · Матч ${input.gameNumber}${input.mapName ? ` · ${escapeHtml(input.mapName)}` : ''}`,
    `🕒 ${escapeHtml(mskDayTime(input.startsAt))}`,
    '',
    `ID: ${code(input.roomId)}`,
    `Пароль: ${input.password ? code(input.password) : '<i>без пароля</i>'}`,
  ];
  if (input.autoDeleteMinutes) lines.push('', `<i>Сообщение удалится через ${input.autoDeleteMinutes} мин после старта матча</i>`);
  return lines.join('\n');
}
