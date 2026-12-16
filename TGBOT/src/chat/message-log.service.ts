/**
 * Журнал ID сообщений по темам — для /clear. Bot API не отдаёт историю чата, поэтому бот
 * запоминает сообщения, которые видел (свои и чужие), не дольше 48 часов: старше Telegram
 * удалять ботам не даёт. Хранится в памяти: после перезапуска бот помнит только новые сообщения.
 */
const WINDOW_MS = 48 * 3600_000;
const PER_THREAD = 3000;

export class MessageLog {
  private readonly threads = new Map<string, Array<{ id: number; at: number }>>();

  private key(chatId: number, threadId: number | null): string {
    return `${chatId}:${threadId ?? 0}`;
  }

  record(chatId: number, threadId: number | null, messageId: number, now = Date.now()): void {
    if (chatId > 0) return; // личные чаты не чистим
    const k = this.key(chatId, threadId);
    let list = this.threads.get(k);
    if (!list) {
      list = [];
      this.threads.set(k, list);
      if (this.threads.size > 5000) this.prune(now);
    }
    if (list.length && (list[list.length - 1] as { id: number }).id === messageId) return;
    list.push({ id: messageId, at: now });
    if (list.length > PER_THREAD) list.splice(0, list.length - PER_THREAD);
  }

  /** ID для удаления: последние count (или все новее afterId), только моложе 48 часов, по убыванию. */
  pick(chatId: number, threadId: number | null, opts: { count?: number; afterId?: number }, now = Date.now()): number[] {
    const list = (this.threads.get(this.key(chatId, threadId)) ?? []).filter((x) => now - x.at < WINDOW_MS - 60_000);
    const ids = [...new Set(list.map((x) => x.id))].sort((a, b) => b - a);
    if (opts.afterId !== undefined) return ids.filter((id) => id > (opts.afterId as number));
    return ids.slice(0, Math.max(0, opts.count ?? 0));
  }

  forget(chatId: number, threadId: number | null, ids: readonly number[]): void {
    const k = this.key(chatId, threadId);
    const set = new Set(ids);
    const list = this.threads.get(k);
    if (list) this.threads.set(k, list.filter((x) => !set.has(x.id)));
  }

  prune(now = Date.now()): void {
    for (const [k, list] of this.threads) {
      const fresh = list.filter((x) => now - x.at < WINDOW_MS);
      if (fresh.length) this.threads.set(k, fresh);
      else this.threads.delete(k);
    }
  }
}
