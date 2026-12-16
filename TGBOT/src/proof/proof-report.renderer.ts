import { bold, escapeHtml } from '../telegram/telegram-html.helpers.ts';

/** Отчёт /proof «игрок × канал» (6.6): читается за 10 секунд, годится для пересылки капитану. */
export type ProofRow = { label: string; status: 'ok' | 'not_subscribed' | 'duplicate' | 'unknown_id' | 'check_failed' | 'banned'; missing: string[] };
export type ProofReportInput = {
  teamName: string;
  teamMatch: 'matched' | 'ambiguous' | 'none';
  rows: ProofRow[];
  valid: number;
  total: number;
  min: number;
  status: 'accepted' | 'rejected' | 'pending';
  kind: 'submit' | 'recheck';
  botUsername: string;
};

function rowText(r: ProofRow, bot: string): string {
  const who = escapeHtml(r.label);
  switch (r.status) {
    case 'ok':
      return `${who} — ✅ все каналы`;
    case 'not_subscribed':
      return `${who} — ❌ не подписан на ${r.missing.map(escapeHtml).join(', ')}`;
    case 'duplicate':
      return `${who} — ⚠️ уже в составе другой команды этого турнира`;
    case 'unknown_id':
      return `${who} — ⏳ пока не вижу: пусть напишет любое сообщение в этом чате или откроет @${escapeHtml(bot)}`;
    case 'check_failed':
      return `${who} — ⚠️ не удалось проверить, повторим позже`;
    case 'banned':
      return `${who} — 🚫 в бан-листе организатора, в составе не засчитан`;
  }
}

export function renderProofReport(r: ProofReportInput): string {
  const match =
    r.teamMatch === 'matched' ? 'найдена в библиотеке' : r.teamMatch === 'ambiguous' ? 'несколько похожих — свяжет организатор' : 'новая — свяжет организатор';
  const head = r.kind === 'recheck' ? `🔁 Перепроверка перед стартом: ${bold(r.teamName)}` : `Команда: ${bold(r.teamName)} (${match})`;
  const verdict =
    r.status === 'accepted'
      ? r.kind === 'recheck'
        ? '✅ Состав в порядке'
        : '✅ Проход засчитан'
      : r.status === 'pending'
        ? '⏳ Ждём игроков, которых бот ещё не видел — досчитаю сам, как только они напишут в чат'
        : r.kind === 'recheck'
          ? '❌ Проблема: подтверждённых меньше минимума, решение за судьёй'
          : '❌ Нет прохода';
  return [head, '', ...r.rows.map((row) => rowText(row, r.botUsername)), '', `Подтверждено: ${r.valid}/${r.total} (минимум ${r.min}) — ${verdict}`].join('\n');
}

export const PARSE_ERRORS: Record<string, string> = {
  no_team: 'Первой строкой укажите название команды, ниже — игроков через @, каждого с новой строки.',
  no_players: 'Не нашёл игроков: укажите @username каждого с новой строки.',
  too_many: 'Слишком много игроков в заявке.',
  too_long: 'Слишком длинная заявка.',
  empty: 'Пустая заявка.',
};
