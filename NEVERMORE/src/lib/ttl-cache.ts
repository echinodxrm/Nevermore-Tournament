/**
 * Короткий кэш в памяти с ограничением числа записей. Чистый модуль (тесты без сборки).
 * Нужен публичным опросам (оверлей OBS): десятки трансляций опрашивают одну группу,
 * а в базу уходит не больше одного запроса за ttl.
 */
export class TtlCache<V> {
  private readonly items = new Map<string, { value: V; expires: number }>();
  private readonly ttlMs: number;
  private readonly maxItems: number;
  private readonly pending = new Map<string, Promise<V>>();

  constructor(ttlMs: number, maxItems: number) {
    this.ttlMs = ttlMs;
    this.maxItems = maxItems;
  }

  get(key: string, now: number = Date.now()): V | undefined {
    const hit = this.items.get(key);
    if (!hit) return undefined;
    if (hit.expires <= now) {
      this.items.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: V, now: number = Date.now()): void {
    this.items.delete(key);
    this.items.set(key, { value, expires: now + this.ttlMs });
    while (this.items.size > this.maxItems) {
      const oldest = this.items.keys().next().value;
      if (oldest === undefined) break;
      this.items.delete(oldest);
    }
  }

  get size(): number {
    return this.items.size;
  }

  /** Значение из кэша или одна общая загрузка на всех одновременных запросивших. */
  async getOrLoad(key: string, load: () => Promise<V>): Promise<V> {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    const inflight = this.pending.get(key);
    if (inflight) return inflight;
    const p = load()
      .then((v) => {
        this.set(key, v);
        return v;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, p);
    return p;
  }
}
