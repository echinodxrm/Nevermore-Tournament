import { gzipSync } from 'node:zlib';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { BotContext } from '../updates/bot-context.types.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { backupDue, backupFileName, filesToPrune, humanBytes, mskNow, parseIdList } from './backup.helpers.ts';

/**
 * Ежедневный бэкап базы (делает бот, раз в сутки после BACKUP_HOUR_MSK):
 *  1) все таблицы, кроме сессий, одноразовых кодов, очереди и паролей лобби → один JSON → gzip;
 *  2) файл кладётся в BACKUP_DIR (если задан; это папка на компьютере, где запущен бот), старые — удаляются;
 *  3) файл уходит владельцу в личку Telegram (BACKUP_SEND_TELEGRAM, до 50 МБ).
 * Картинки (шапки, логотипы) в бэкап не входят — они лежат в хранилище Supabase.
 */
const TELEGRAM_LIMIT = 49 * 1024 * 1024;
const CHECK_EVERY_MS = 10 * 60_000;
/** После неудачи — не чаще раза в час, чтобы не долбить базу и Telegram. */
const RETRY_AFTER_MS = 60 * 60_000;

export async function runBackupOnce(ctx: BotContext, now = new Date()): Promise<{ bytes: number; tables: number; rows: number; file: string; sent: number; savedTo: string | null }> {
  const id = await ctx.data.backupStarted();
  try {
    const tables = await ctx.data.backupTables();
    const dump: Record<string, unknown[]> = {};
    let rows = 0;
    for (const t of tables) {
      const data = await ctx.data.backupTable(t);
      dump[t] = data;
      rows += data.length;
    }
    const json = JSON.stringify({ format: 'nevermore-backup', version: 1, createdAt: now.toISOString(), tables: dump });
    const gz = gzipSync(Buffer.from(json, 'utf8'), { level: 9 });
    const file = backupFileName(now);

    let savedTo: string | null = null;
    if (ctx.env.BACKUP_DIR) {
      const dir = path.resolve(ctx.env.BACKUP_DIR);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, file), gz, { mode: 0o600 });
      savedTo = dir;
      for (const old of filesToPrune(await readdir(dir), now, ctx.env.BACKUP_KEEP_DAYS)) await rm(path.join(dir, old), { force: true });
    }

    let sent = 0;
    if (ctx.env.BACKUP_SEND_TELEGRAM) {
      const recipients = parseIdList(ctx.env.BACKUP_TELEGRAM_IDS);
      const to = recipients.length ? recipients : await ctx.data.ownerTelegramIds();
      if (gz.byteLength > TELEGRAM_LIMIT) {
        logger.warn('backup.too_big_for_telegram', { bytes: gz.byteLength });
      } else {
        const caption = `🗄 Бэкап NEVERMORE за ${mskNow(now).day}\nТаблиц: ${tables.length} · строк: ${rows} · ${humanBytes(gz.byteLength)}\n\nХраните файл в надёжном месте: в нём данные игроков.`;
        for (const chatId of to) {
          const res = await ctx.api.sendDocument(chatId, file, gz, caption);
          if (res.ok) sent += 1;
          else logger.warn('backup.send_failed', { failure: res.failure.kind });
        }
      }
    }
    await ctx.data.backupFinished(id, { ok: true, bytes: gz.byteLength, tables: tables.length, rows });
    return { bytes: gz.byteLength, tables: tables.length, rows, file, sent, savedTo };
  } catch (error) {
    await ctx.data.backupFinished(id, { ok: false, error: error instanceof Error ? error.message : 'unknown' }).catch(() => undefined);
    throw error;
  }
}

export function startDailyBackup(ctx: BotContext, signal: AbortSignal, sleep: (ms: number, s: AbortSignal) => Promise<void>): Promise<void> {
  return (async () => {
    if (!ctx.env.BACKUP_ENABLED) return;
    // Сначала дать боту запуститься
    await sleep(60_000, signal);
    while (!signal.aborted) {
      try {
        const now = new Date();
        const lastOk = await ctx.data.lastBackupOkAt();
        const lastTry = await ctx.data.lastBackupAttemptAt();
        const recentFail = lastTry && lastTry !== lastOk && now.getTime() - Date.parse(lastTry) < RETRY_AFTER_MS;
        if (backupDue(now, ctx.env.BACKUP_HOUR_MSK, lastOk) && !recentFail) {
          const r = await runBackupOnce(ctx, now);
          logger.info('backup.done', { bytes: r.bytes, tables: r.tables, rows: r.rows, sent: r.sent, saved: Boolean(r.savedTo) });
        }
      } catch (error) {
        logger.error('backup.failed', { error });
      }
      await sleep(CHECK_EVERY_MS, signal);
    }
  })();
}
