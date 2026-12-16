/**
 * Кэш картинок публичного бакета в памяти сайта (LRU по байтам). Файлы неизменяемы
 * (случайные имена, загрузка без перезаписи), поэтому срок жизни не нужен — только объём.
 * Чистый модуль, покрыт unit-тестами.
 */
export class ByteLruCache {
  private readonly items = new Map<string, ArrayBuffer>();
  private bytes = 0;
  private readonly maxBytes: number;
  private readonly maxItemBytes: number;

  constructor(maxBytes: number, maxItemBytes: number) {
    this.maxBytes = maxBytes;
    this.maxItemBytes = maxItemBytes;
  }

  get(key: string): ArrayBuffer | undefined {
    const v = this.items.get(key);
    if (!v) return undefined;
    // Обращение поднимает запись наверх (Map хранит порядок вставки)
    this.items.delete(key);
    this.items.set(key, v);
    return v;
  }

  set(key: string, value: ArrayBuffer): void {
    if (value.byteLength > this.maxItemBytes || value.byteLength > this.maxBytes) return;
    const old = this.items.get(key);
    if (old) {
      this.bytes -= old.byteLength;
      this.items.delete(key);
    }
    this.items.set(key, value);
    this.bytes += value.byteLength;
    for (const [k, v] of this.items) {
      if (this.bytes <= this.maxBytes) break;
      this.items.delete(k);
      this.bytes -= v.byteLength;
    }
  }

  get size(): { items: number; bytes: number } {
    return { items: this.items.size, bytes: this.bytes };
  }
}

/** Путь файла публичного бакета: только наши папки и картинки, без «..» и прочего. */
export const SAFE_PUBLIC_PATH = /^[a-z0-9-]+(\/[a-z0-9-]+)*\.(png|jpg|jpeg|webp)$/;

export function mediaContentType(path: string): string | null {
  const ext = /\.([a-z]+)$/.exec(path)?.[1];
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  return null;
}
