import type { BotContext } from '../updates/bot-context.types.ts';
import type { SheetSource } from '../data/bot-data.service.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { GoogleSheets, sheetTitle } from '../sheets/google-sheets.client.ts';
import { formatMoney, type Currency } from './payment-message.parser.ts';

/**
 * Лист Google на турнир (организатор выбирает таблицу, бот ведёт лист с названием турнира):
 *   Название турнира / Обновлено …
 *   Стадии: стадия | оплачено слотов | заработано
 *   Итого
 *   Чеки: дата | стадия | группа | команда | кто платил | сумма | валюта | чек | комментарий
 * Лист пересобирается целиком после любой правки оплат (раз в минуту, до 8 попыток).
 */
export function buildPaymentSheet(src: SheetSource, siteUrl: string | null, now = new Date()): Array<Array<string | number>> {
  const msk = (iso: string | Date) =>
    new Date(iso).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  const safe = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v);
  const stageName = new Map(src.stages.map((s) => [s.id, s.name]));
  const money = (sum: Map<string, number>) => [...sum.entries()].map(([c, v]) => formatMoney(Math.round(v * 100) / 100, c as Currency)).join(' + ') || '0';
  const add = (m: Map<string, number>, c: string, v: number) => m.set(c, (m.get(c) ?? 0) + v);

  const rows: Array<Array<string | number>> = [[safe(src.title)], [`Обновлено ${msk(now)} МСК`], [], ['Стадия', 'Оплачено слотов', 'Заработано']];
  const total = new Map<string, number>();
  const stageOrder = [...src.stages.map((s) => s.id), null];
  for (const id of stageOrder) {
    const list = src.payments.filter((p) => p.stage_id === id);
    if (!list.length && id === null) continue;
    const sum = new Map<string, number>();
    for (const p of list) {
      add(sum, p.currency, p.amount);
      add(total, p.currency, p.amount);
    }
    rows.push([safe(id ? (stageName.get(id) ?? 'Стадия') : 'Без стадии'), list.length, money(sum)]);
  }
  rows.push(['ИТОГО', src.payments.length, money(total)], [], ['Чеки'], ['Дата (МСК)', 'Стадия', 'Группа', 'Команда', 'Кто платил', 'Сумма', 'Валюта', 'Чек', 'Комментарий']);
  for (const p of src.payments) {
    rows.push([
      msk(p.paid_at),
      safe(p.stage_id ? (stageName.get(p.stage_id) ?? '') : ''),
      safe(p.group_name ?? ''),
      safe(p.team_name),
      safe(p.payer ?? ''),
      p.amount,
      p.currency,
      p.receipt_path && siteUrl ? `${siteUrl}/receipt/${p.receipt_token}` : '',
      safe(p.note ?? ''),
    ]);
  }
  return rows;
}

export async function rebuildSheetsOnce(ctx: BotContext, sheets: GoogleSheets, siteUrl: string | null): Promise<number> {
  const due = await ctx.data.sheetsToRebuild();
  let done = 0;
  for (const job of due) {
    try {
      const src = await ctx.data.tournamentSheetData(job.tournamentId);
      if (!src) continue;
      await sheets.replaceSheet(job.spreadsheetId, sheetTitle(src.title), buildPaymentSheet(src, siteUrl));
      await ctx.data.markSheetSynced(job.tournamentId, job.dirtyAt);
      await ctx.data.setPaymentSheetError(job.ownerId, null);
      done += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ошибка Google';
      await ctx.data.markSheetFailed(job.tournamentId, message);
      await ctx.data.setPaymentSheetError(job.ownerId, message);
      logger.warn('payments.sheet_failed');
    }
  }
  return done;
}

export function startPaymentSheets(ctx: BotContext, sheets: GoogleSheets | null, siteUrl: string | null, signal: AbortSignal, sleep: (ms: number, s: AbortSignal) => Promise<void>): Promise<void> {
  return (async () => {
    if (!sheets) return;
    while (!signal.aborted) {
      try {
        const n = await rebuildSheetsOnce(ctx, sheets, siteUrl);
        if (n) logger.info('payments.sheets_rebuilt', { count: n });
      } catch (error) {
        logger.error('payments.sheet_loop_failed', { error });
      }
      await sleep(60_000, signal);
    }
  })();
}
