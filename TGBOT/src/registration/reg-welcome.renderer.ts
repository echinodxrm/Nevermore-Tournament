import type { RegWelcomeData } from '../data/bot-data.service.ts';
import { bold, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { mskDayTime } from '../render/time.helpers.ts';

/**
 * «Вы зарегистрированы» капитану в личку. Способ выбирает сам капитан:
 *  bot  — всё в боте (группа, слот, время) + кнопка «Тимлист»;
 *  chat — коротко и ссылка на капчат турнира (если организатор её указал).
 */
type Button = { text: string; url: string } | { text: string; callback_data: string };

export function regWelcomeMessage(d: RegWelcomeData, pref: 'bot' | 'chat', siteUrl: string | null): { text: string; keyboard: Button[][] } {
  const where = `${escapeHtml(d.tournamentTitle)}${d.stageName ? ` · ${escapeHtml(d.stageName)}` : ''}`;
  const head = `✅ ${bold(d.teamName)} [${escapeHtml(d.teamTag)}] зарегистрирована`;
  const chatBtn: Button[] = d.captainChatUrl ? [{ text: '💬 Капчат турнира', url: d.captainChatUrl }] : [];
  const pageBtn: Button[] = siteUrl && d.tournamentSlug ? [{ text: '🌐 Страница турнира', url: `${siteUrl}/events/${d.tournamentSlug}` }] : [];

  if (pref === 'chat' && d.captainChatUrl) {
    return {
      text: `${head}\n🏆 ${where}\n👥 Группа ${escapeHtml(d.groupName)}, слот ${d.slot}\n\nСписки, лобби и новости — в капчате турнира 👇`,
      keyboard: [chatBtn, [{ text: '⚙️ Присылать всё сюда, в бот', callback_data: 'dp:bot' }]],
    };
  }
  const time = d.startsAt ? `\n🕒 ${escapeHtml(mskDayTime(d.startsAt))} МСК` : '';
  return {
    text: `${head}\n🏆 ${where}\n👥 Группа ${escapeHtml(d.groupName)}, слот ${d.slot}${time}\n\nID и пароль лобби придут сюда перед игрой.`,
    keyboard: [
      [{ text: '📋 Тимлист группы', callback_data: `tlv:${d.groupId}` }],
      ...(chatBtn.length || pageBtn.length ? [[...chatBtn, ...pageBtn]] : []),
      ...(d.captainChatUrl ? [[{ text: '⚙️ Присылать ссылкой на капчат', callback_data: 'dp:chat' }]] : []),
    ],
  };
}

/** Капитан ещё не запускал бота: подсказка в ответе в чате (Telegram не даёт боту написать первым). */
export function startBotHint(botUsername: string, captain: string | null): string {
  return `\n\n${captain ? `@${escapeHtml(captain)}, ` : ''}запустите бота @${escapeHtml(botUsername)} — туда сразу придут слот, тимлист и лобби.`;
}
