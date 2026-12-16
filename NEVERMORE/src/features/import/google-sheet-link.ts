/**
 * Ссылка на Google Таблицу → адрес выгрузки CSV. Сервер ходит только на docs.google.com
 * (адрес собирается из ID таблицы и номера листа, а не берётся из ссылки как есть — без SSRF).
 * Таблица должна быть открыта «всем, у кого есть ссылка» (только просмотр).
 */
export function googleSheetCsvUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;
  const id = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})(?:\/|$)/)?.[1];
  if (!id) return null;
  const gid = (url.hash.match(/gid=(\d{1,12})/) ?? url.search.match(/[?&]gid=(\d{1,12})/))?.[1] ?? '0';
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
}

/** Результаты группы → CSV для Excel (разделитель «;», BOM — чтобы кириллица открылась сразу). */
export function standingsCsv(rows: ReadonlyArray<Record<string, string | number>>, headers: readonly string[]): string {
  const cell = (v: string | number) => {
    let s = String(v);
    // Формулы в Excel не исполняем: =, +, -, @ в начале текста экранируются
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [headers.join(';'), ...rows.map((r) => headers.map((h) => cell(r[h] ?? '')).join(';'))].join('\r\n') + '\r\n';
}
