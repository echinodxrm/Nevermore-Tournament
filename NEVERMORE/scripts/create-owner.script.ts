/**
 * SEC-20. Создание первого владельца платформы (или сброс его пароля).
 * Паролей по умолчанию нет: пароль вводится в терминале (ввод скрыт) или подаётся через stdin.
 *
 *   npm run create-owner -- --username owner
 *   npm run create-owner -- --username owner --reset         # сменить пароль и разлогинить везде
 *   printf '%s\n' "$PASS" | npm run create-owner -- --username owner --stdin
 *
 * Нужны переменные NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY (из .env или окружения).
 */
import { createClient } from '@supabase/supabase-js';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline';
import { hashPassword, isPasswordLengthValid, PASSWORD_MIN_LENGTH } from '../src/lib/security/password.crypto.ts';

type Args = { username: string; reset: boolean; fromStdin: boolean; allowAdditional: boolean };

function parseArgs(argv: string[]): Args {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const username = (get('--username') ?? '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    throw new Error('Укажите --username: 3–32 символа, a–z, 0–9, «_», «.», «-»');
  }
  return {
    username,
    reset: argv.includes('--reset'),
    fromStdin: argv.includes('--stdin'),
    allowAdditional: argv.includes('--allow-additional-owner'),
  };
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: stdin, output: stdout, terminal: true });
    const write = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput.bind(rl);
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.includes(question)) write(s);
      else write('*');
    };
    rl.question(question, (answer) => {
      rl.close();
      stdout.write('\n');
      resolve(answer);
    });
  });
}

async function readStdinLine(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '';
}

async function readPassword(fromStdin: boolean): Promise<string> {
  if (fromStdin) return readStdinLine();
  if (!stdin.isTTY) throw new Error('Нет терминала: используйте --stdin и подайте пароль через stdin');
  const first = await askHidden(`Пароль (минимум ${PASSWORD_MIN_LENGTH} символов): `);
  const second = await askHidden('Повторите пароль: ');
  if (first !== second) throw new Error('Пароли не совпадают');
  return first;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Задайте NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const existing = await db.from('app_users').select('id, role').eq('username', args.username).maybeSingle();
  if (existing.error) throw new Error(`Не удалось прочитать app_users: ${existing.error.message}. Применена ли миграция?`);

  if (existing.data && !args.reset) throw new Error('Пользователь уже существует. Для смены пароля добавьте --reset');
  if (existing.data && existing.data.role !== 'owner') throw new Error('Пользователь существует и не является владельцем');
  if (!existing.data) {
    const owners = await db.from('app_users').select('id', { count: 'exact', head: true }).eq('role', 'owner');
    if (owners.error) throw new Error(owners.error.message);
    if ((owners.count ?? 0) > 0 && !args.allowAdditional) {
      throw new Error('Владелец уже есть. Второго владельца можно создать только с флагом --allow-additional-owner');
    }
  }

  const password = await readPassword(args.fromStdin);
  if (!isPasswordLengthValid(password)) throw new Error(`Пароль должен быть не короче ${PASSWORD_MIN_LENGTH} символов`);
  const passwordHash = await hashPassword(password);

  if (existing.data) {
    const upd = await db.from('app_users').update({ password_hash: passwordHash, is_active: true }).eq('id', existing.data.id);
    if (upd.error) throw new Error(upd.error.message);
    const revoke = await db.rpc('revoke_user_sessions', { p_user_id: existing.data.id });
    if (revoke.error) throw new Error(revoke.error.message);
    await db.from('audit_log').insert({ actor_user_id: existing.data.id, actor_role: 'owner', action: 'account.password_reset', object_type: 'app_user', object_id: existing.data.id, after_data: { via: 'create-owner script' } });
    console.log(JSON.stringify({ ok: true, action: 'password_reset', username: args.username }));
    return;
  }

  const created = await db
    .from('app_users')
    .insert({ username: args.username, password_hash: passwordHash, role: 'owner' })
    .select('id')
    .single();
  if (created.error) throw new Error(created.error.message);
  await db.from('audit_log').insert({ actor_user_id: created.data.id, actor_role: 'owner', action: 'account.created', object_type: 'app_user', object_id: created.data.id, after_data: { via: 'create-owner script', role: 'owner' } });
  console.log(JSON.stringify({ ok: true, action: 'owner_created', username: args.username }));
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
});
