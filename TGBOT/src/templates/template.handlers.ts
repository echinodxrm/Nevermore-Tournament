import type { BotContext } from '../updates/bot-context.types.ts';
import type { TgMessage } from '../telegram/telegram-update.schemas.ts';
import { bold, code, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { replyTo } from '../updates/replies.service.ts';
import { entitiesToHtml } from './entities-html.converter.ts';
import { checkTemplate, fillTemplate, parseTemplateKind, TEMPLATE_FIELDS, TEMPLATE_KINDS, templateHelp, type TemplateKind } from './template.render.ts';

/**
 * Шаблоны сообщений в личке с ботом (только организатор с привязанным аккаунтом):
 *   /template            — список шаблонов
 *   /template тимлист    — бот ждёт образец: следующее сообщение (с премиум-эмодзи, жирным и т.д.)
 *   /template сброс тимлист — вернуть стандартный
 * Премиум-эмодзи бот покажет, если у владельца бота есть Telegram Premium.
 */
const WAIT_MS = 10 * 60_000;
const waiting = new Map<number, { kind: TemplateKind; at: number }>();

const SAMPLE: Record<TemplateKind, Record<string, string>> = {
  teamlist: { tournament: 'NEVERMORE CUP', date: '01/12, 18:00', stage: 'QUALIFICATIONS', group: 'A', filled: '16', capacity: '18', confirmed: '12', slots: '03. HyperPower | HP | @iamx_o\n04. Vortex | VC | @zkzmk11', updated: '17:05' },
  teamlist_row: { n: '04', team: 'HyperPower', tag: 'HP', captain: '@iamx_o', vip: '⭐', check: '✓', crown: '' },
  teamlist_empty: { n: '05' },
  lobby: { tournament: 'NEVERMORE CUP', stage: 'QUALIFICATIONS', group: 'A', game: '1', map: 'Erangel', time: '01/12, 18:00', id: '<code>1234567</code>', password: '<code>777</code>' },
  register: { team: 'HyperPower', tag: 'HP', captain: '@iamx_o', slot: '7', group: 'A', stage: 'QUALIFICATIONS', tournament: 'NEVERMORE CUP', time: '01/12, 18:00' },
  payout: { tournament: 'NEVERMORE CUP', stage: 'QUARTERFINALS', slot: '4', team: 'HyperPower', amount: '500 ₽', payer: '@iamx_o', date: '01/12' },
};

export async function handleTemplateCommand(ctx: BotContext, m: TgMessage, args: string[]): Promise<void> {
  if (m.chat.type !== 'private' || !m.from) return;
  const userId = await ctx.data.linkedUserId(m.from.id);
  if (!userId) return replyTo(ctx, m, null, 'Шаблоны — для организаторов. Привяжите аккаунт: «Профиль» на сайте → /link КОД.');
  const resetWords = ['сброс', 'reset', 'удалить'];
  if (args[0] && resetWords.includes(args[0].toLowerCase())) {
    const kind = parseTemplateKind(args[1]);
    if (!kind) return replyTo(ctx, m, null, `Какой шаблон сбросить? Например: ${code('/template сброс тимлист')}`);
    await ctx.data.deleteTemplate(userId, kind);
    return replyTo(ctx, m, null, `Шаблон «${escapeHtml(TEMPLATE_FIELDS[kind].title)}» сброшен на стандартный.`);
  }
  const kind = parseTemplateKind(args[0]);
  if (!kind) {
    const mine = await ctx.data.templatesFor(userId);
    const lines = TEMPLATE_KINDS.map((k) => `${mine[k] ? '✅' : '▫️'} ${escapeHtml(TEMPLATE_FIELDS[k].title)} — ${code(`/template ${k}`)}`);
    return replyTo(
      ctx,
      m,
      null,
      [bold('Шаблоны сообщений'), '', ...lines, '', 'После команды пришлите мне образец сообщения — можно с премиум-эмодзи, жирным, цитатами. Сбросить: /template сброс тимлист'].join('\n'),
    );
  }
  waiting.set(m.from.id, { kind, at: Date.now() });
  await replyTo(
    ctx,
    m,
    null,
    [
      `${bold(TEMPLATE_FIELDS[kind].title)}: пришлите образец следующим сообщением.`,
      '',
      'Подстановки:',
      ...templateHelp(kind).map(escapeHtml),
      '',
      'Отмена — /cancel',
    ].join('\n'),
  );
}

export function cancelTemplateCapture(userId: number): boolean {
  return waiting.delete(userId);
}

/** Сообщение в личке: если ждём образец шаблона — сохраняем. true — обработано. */
export async function handleTemplateSample(ctx: BotContext, m: TgMessage): Promise<boolean> {
  if (m.chat.type !== 'private' || !m.from || !m.text) return false;
  const w = waiting.get(m.from.id);
  if (!w) return false;
  if (Date.now() - w.at > WAIT_MS) {
    waiting.delete(m.from.id);
    return false;
  }
  const userId = await ctx.data.linkedUserId(m.from.id);
  if (!userId) {
    waiting.delete(m.from.id);
    return false;
  }
  const html = entitiesToHtml(m.text, m.entities).trim();
  const check = checkTemplate(w.kind, html);
  if (!check.ok) {
    const parts = [];
    if (check.missing.length) parts.push(`не хватает: ${check.missing.map((k) => `{${k}}`).join(', ')}`);
    if (check.unknown.length) parts.push(`не знаю: ${check.unknown.map((k) => `{${escapeHtml(k)}}`).join(', ')}`);
    await replyTo(ctx, m, null, `Шаблон не сохранён — ${parts.join('; ')}. Пришлите исправленный образец или /cancel.`);
    return true;
  }
  if (html.length > 8000) {
    await replyTo(ctx, m, null, 'Слишком длинный шаблон. Сократите и пришлите снова.');
    return true;
  }
  waiting.delete(m.from.id);
  await ctx.data.saveTemplate(userId, w.kind, html);
  await ctx.data.audit({ actorUserId: userId, telegramId: m.from.id, action: 'bot_template.saved', objectType: 'bot_template', objectId: null, after: { kind: w.kind } });
  await replyTo(ctx, m, null, `✅ Шаблон сохранён. Так он будет выглядеть:\n\n${fillTemplate(w.kind, html, SAMPLE[w.kind])}`);
  return true;
}
