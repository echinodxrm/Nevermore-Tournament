#!/usr/bin/env node
/**
 * Бэкап NEVERMORE (.json.gz из лички бота или папки BACKUP_DIR) → SQL для восстановления.
 *
 *   node scripts/backup-to-sql.mjs nevermore-backup-2026-12-07_0500.json.gz > restore.sql
 *
 * Как восстановить: в пустом проекте Supabase выполнить supabase_migration.sql, затем restore.sql
 * (SQL Editor). Строки, которые уже есть, пропускаются (on conflict do nothing). На время загрузки
 * триггеры и проверки ссылок выключены (session_replication_role = replica), поэтому порядок таблиц
 * не важен и капитанам не уйдут повторные сообщения.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const file = process.argv[2];
if (!file) {
  console.error('Укажите файл бэкапа: node scripts/backup-to-sql.mjs nevermore-backup-….json.gz > restore.sql');
  process.exit(1);
}
const raw = readFileSync(file);
const data = JSON.parse((file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8'));
if (data?.format !== 'nevermore-backup' || typeof data.tables !== 'object') {
  console.error('Это не бэкап NEVERMORE');
  process.exit(1);
}

const out = [];
out.push(`-- Восстановление NEVERMORE из бэкапа от ${data.createdAt}`);
out.push('begin;');
out.push('set local session_replication_role = replica;');
let total = 0;
for (const [table, rows] of Object.entries(data.tables)) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(table)) throw new Error(`Неверное имя таблицы: ${table}`);
  if (!Array.isArray(rows) || rows.length === 0) continue;
  // Части по 500 строк, чтобы SQL Editor не упёрся в размер одного запроса
  for (let i = 0; i < rows.length; i += 500) {
    const json = JSON.stringify(rows.slice(i, i + 500));
    let tag = 'nm';
    while (json.includes(`$${tag}$`)) tag += 'x';
    out.push(
      `insert into public.${table} overriding system value select * from jsonb_populate_recordset(null::public.${table}, $${tag}$${json}$${tag}$::jsonb) on conflict do nothing;`,
    );
  }
  total += rows.length;
}
// Счётчики identity-колонок — за последними id, иначе новые записи упрутся в дубли
out.push(`do $$
declare r record;
begin
  for r in select c.relname as t, a.attname as col
             from pg_attribute a join pg_class c on c.oid = a.attrelid
            where c.relnamespace = 'public'::regnamespace and a.attidentity <> '' loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce((select max(%I) from public.%I), 0) + 1, false)', 'public.' || r.t, r.col, r.col, r.t);
  end loop;
end $$;`);
out.push('commit;');
out.push(`-- строк: ${total}`);
process.stdout.write(out.join('\n') + '\n');
