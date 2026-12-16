import 'server-only';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { normalizeName } from '@/lib/slug.helpers';
import { downloadPrivateFile, uploadPrivateFile } from '@/lib/storage-upload.server';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';
import { parsePaymentMessage, type Currency } from '@/features/payments/payments.parser';

/**
 * Оплаты слотов: команды платят за слот на стадии, организатор записывает оплату и чек —
 * здесь или в закрытой группе бота (/payments). Только владелец турнира. Таблица Google:
 * лист на турнир (стадии, заработано за стадию, все чеки) — бот пересобирает его сам.
 */
export const RECEIPTS_BUCKET = 'payment-receipts';

export type PaymentRow = {
  id: string;
  stageId: string | null;
  stageName: string | null;
  groupName: string | null;
  teamName: string;
  amount: number;
  currency: Currency;
  payer: string | null;
  note: string | null;
  paidAt: string;
  source: 'panel' | 'telegram';
  receiptToken: string | null;
};

export type StageEarning = { stageId: string | null; name: string; count: number; totals: Array<{ currency: Currency; amount: number }> };

export type PaymentSettings = { spreadsheetId: string | null; enabled: boolean; lastError: string | null; sheetState: { syncedAt: string | null; lastError: string | null; pending: boolean } | null };

export async function listPayments(user: SessionUser, tournamentId: string): Promise<{ payments: PaymentRow[]; stages: Array<{ id: string; name: string }>; byStage: StageEarning[] }> {
  await requireTournamentAccess(user, tournamentId, 'payments.manage');
  const [rows, stages] = await Promise.all([
    getDb()
      .from('slot_payments')
      .select('id, stage_id, team_name, amount, currency, payer, note, paid_at, source, receipt_path, receipt_token, groups(name), stages(name)')
      .eq('tournament_id', tournamentId)
      .order('paid_at', { ascending: false })
      .limit(1000),
    getDb().from('stages').select('id, name, position').eq('tournament_id', tournamentId).order('position'),
  ]);
  const payments = (
    unwrap(rows, 'payments.list') as unknown as Array<{
      id: string;
      stage_id: string | null;
      team_name: string;
      amount: number | string;
      currency: Currency;
      payer: string | null;
      note: string | null;
      paid_at: string;
      source: 'panel' | 'telegram';
      receipt_path: string | null;
      receipt_token: string;
      groups: { name: string } | null;
      stages: { name: string } | null;
    }>
  ).map((r) => ({
    id: r.id,
    stageId: r.stage_id,
    stageName: r.stages?.name ?? null,
    groupName: r.groups?.name ?? null,
    teamName: r.team_name,
    amount: Number(r.amount),
    currency: r.currency,
    payer: r.payer,
    note: r.note,
    paidAt: r.paid_at,
    source: r.source,
    receiptToken: r.receipt_path ? r.receipt_token : null,
  }));
  const stageList = (unwrap(stages, 'payments.stages') as Array<{ id: string; name: string }>).map((s) => ({ id: s.id, name: s.name }));
  return { payments, stages: stageList, byStage: earningsByStage(payments, stageList) };
}

export function earningsByStage(payments: readonly PaymentRow[], stages: ReadonlyArray<{ id: string; name: string }>): StageEarning[] {
  const out: StageEarning[] = [];
  for (const st of [...stages, { id: null, name: 'Без стадии' }]) {
    const list = payments.filter((p) => p.stageId === st.id);
    if (st.id === null && !list.length) continue;
    const sums = new Map<Currency, number>();
    for (const p of list) sums.set(p.currency, Math.round(((sums.get(p.currency) ?? 0) + p.amount) * 100) / 100);
    out.push({ stageId: st.id, name: st.name, count: list.length, totals: [...sums.entries()].map(([currency, amount]) => ({ currency, amount })) });
  }
  return out;
}

async function teamIdByName(name: string): Promise<string | null> {
  const r = unwrap(await getDb().rpc('match_team_exact', { p_normalized: normalizeName(name) }), 'payments.match') as { match: string; team_id?: string };
  return r.match === 'matched' ? (r.team_id ?? null) : null;
}

/** Чек: только картинка, перекодируется в JPEG (метаданные и EXIF убираются), до 10 МБ. */
async function storeReceipt(tournamentId: string, file: File): Promise<string> {
  if (file.size > 10 * 1024 * 1024) throw new AppError('validation', 'Чек — до 10 МБ');
  let jpeg: Buffer;
  try {
    jpeg = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 }).rotate().resize({ width: 2000, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    throw new AppError('validation', 'Чек — фото или скриншот (JPG, PNG, WEBP)');
  }
  const path = `${tournamentId}/${randomUUID()}.jpg`;
  await uploadPrivateFile(RECEIPTS_BUCKET, path, jpeg, 'image/jpeg');
  return path;
}

export async function addPayments(
  user: SessionUser,
  tournamentId: string,
  input: { text: string; stageId: string; currency: Currency; receipt: File | null },
  meta: RequestMeta,
): Promise<{ saved: number; errors: string[] }> {
  await requireTournamentAccess(user, tournamentId, 'payments.manage');
  const stage = unwrapMaybe(await getDb().from('stages').select('id').eq('id', input.stageId).eq('tournament_id', tournamentId).maybeSingle(), 'payments.stage');
  if (!stage) throw new AppError('validation', 'Выберите стадию турнира');
  const parsed = parsePaymentMessage(input.text, input.currency);
  if (!parsed.items.length) throw new AppError('validation', 'Не нашёл оплат. Формат строки: «HyperPower 500 @кто_платил»');
  const receiptPath = input.receipt && input.receipt.size > 0 ? await storeReceipt(tournamentId, input.receipt) : null;
  const rows = [];
  for (const it of parsed.items) {
    const teamId = await teamIdByName(it.team);
    const slot = teamId
      ? (unwrapMaybe(await getDb().from('group_slots').select('group_id').eq('stage_id', input.stageId).eq('team_id', teamId).maybeSingle(), 'payments.slot') as { group_id: string } | null)
      : null;
    rows.push({
      tournament_id: tournamentId,
      stage_id: input.stageId,
      group_id: slot?.group_id ?? null,
      team_id: teamId,
      team_name: it.team,
      amount: it.amount,
      currency: it.currency,
      payer: it.payer ? `@${it.payer}` : null,
      note: it.note,
      source: 'panel',
      receipt_path: receiptPath,
      created_by: user.id,
    });
  }
  unwrap(await getDb().from('slot_payments').insert(rows), 'payments.insert');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'payments.added', objectType: 'tournament', objectId: tournamentId, tournamentId, after: { count: rows.length, stage_id: input.stageId, source: 'panel' }, ip: meta.ip, userAgent: meta.userAgent });
  return { saved: rows.length, errors: [...parsed.headers, ...parsed.errors] };
}

export async function deletePayment(user: SessionUser, tournamentId: string, paymentId: string, meta: RequestMeta): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'payments.manage');
  const before = unwrapMaybe(await getDb().from('slot_payments').select('team_name, amount, currency, stage_id').eq('id', paymentId).eq('tournament_id', tournamentId).maybeSingle(), 'payments.own');
  if (!before) throw new AppError('not_found');
  unwrap(await getDb().from('slot_payments').delete().eq('id', paymentId).eq('tournament_id', tournamentId), 'payments.delete');
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'payments.deleted', objectType: 'slot_payment', objectId: paymentId, tournamentId, before: before as Record<string, unknown>, ip: meta.ip, userAgent: meta.userAgent });
}

/** Пересобрать лист турнира сейчас (например, после того как открыли доступ к таблице). */
export async function requestSheetRebuild(user: SessionUser, tournamentId: string): Promise<void> {
  await requireTournamentAccess(user, tournamentId, 'payments.manage');
  unwrap(
    await getDb().from('payment_sheet_state').upsert({ tournament_id: tournamentId, dirty_at: new Date().toISOString(), attempts: 0, last_error: null }, { onConflict: 'tournament_id' }),
    'payments.rebuild',
  );
}

export async function getPaymentSettings(user: SessionUser, tournamentId: string): Promise<PaymentSettings> {
  const [row, state] = await Promise.all([
    getDb().from('payment_settings').select('spreadsheet_id, enabled, last_error').eq('user_id', user.id).maybeSingle(),
    getDb().from('payment_sheet_state').select('dirty_at, synced_at, last_error').eq('tournament_id', tournamentId).maybeSingle(),
  ]);
  const s = unwrapMaybe(row, 'payments.settings') as { spreadsheet_id: string | null; enabled: boolean; last_error: string | null } | null;
  const st = unwrapMaybe(state, 'payments.state') as { dirty_at: string; synced_at: string | null; last_error: string | null } | null;
  return {
    spreadsheetId: s?.spreadsheet_id ?? null,
    enabled: s?.enabled ?? false,
    lastError: s?.last_error ?? null,
    sheetState: st ? { syncedAt: st.synced_at, lastError: st.last_error, pending: !st.synced_at || st.synced_at < st.dirty_at } : null,
  };
}

/** Ссылка или ID таблицы → ID. */
export function spreadsheetIdFrom(input: string): string | null {
  const v = input.trim();
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})/.exec(v);
  const id = m ? (m[1] as string) : v;
  return /^[A-Za-z0-9_-]{20,100}$/.test(id) ? id : null;
}

export async function savePaymentSettings(user: SessionUser, input: { sheet: string; enabled: boolean }, meta: RequestMeta): Promise<void> {
  const id = input.sheet.trim() ? spreadsheetIdFrom(input.sheet) : null;
  if (input.sheet.trim() && !id) throw new AppError('validation', 'Вставьте ссылку на таблицу Google целиком');
  if (input.enabled && !id) throw new AppError('validation', 'Чтобы включить выгрузку, укажите таблицу');
  unwrap(await getDb().from('payment_settings').upsert({ user_id: user.id, spreadsheet_id: id, enabled: input.enabled, last_error: null }, { onConflict: 'user_id' }), 'payments.settings_save');
  if (input.enabled) {
    // Все турниры организатора — пересобрать листы в новой таблице
    const tournaments = unwrap(await getDb().from('tournaments').select('id').eq('owner_id', user.id).limit(500), 'payments.owner_t') as Array<{ id: string }>;
    const withPayments = unwrap(await getDb().from('slot_payments').select('tournament_id').in('tournament_id', tournaments.map((t) => t.id)).limit(2000), 'payments.owner_p') as Array<{
      tournament_id: string;
    }>;
    const ids = [...new Set(withPayments.map((p) => p.tournament_id))];
    if (ids.length) {
      unwrap(
        await getDb()
          .from('payment_sheet_state')
          .upsert(ids.map((tid) => ({ tournament_id: tid, dirty_at: new Date().toISOString(), attempts: 0, last_error: null })), { onConflict: 'tournament_id' }),
        'payments.dirty_all',
      );
    }
  }
  await writeAudit({ actorUserId: user.id, actorRole: user.role, action: 'payments.sheet_settings', objectType: 'payment_settings', objectId: null, after: { enabled: input.enabled, has_sheet: Boolean(id) }, ip: meta.ip, userAgent: meta.userAgent });
}

/** Чек по ссылке из таблицы: токен из 32 hex знаков, картинка из приватного хранилища. */
export async function receiptByToken(token: string): Promise<Buffer | null> {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  const row = unwrapMaybe(await getDb().from('slot_payments').select('receipt_path').eq('receipt_token', token).maybeSingle(), 'payments.receipt') as { receipt_path: string | null } | null;
  if (!row?.receipt_path) return null;
  return downloadPrivateFile(RECEIPTS_BUCKET, row.receipt_path);
}

/** Команды стадии, за которых есть оплата (для значка «₽» у слота). */
export async function paidTeamIds(stageId: string, teamIds: string[]): Promise<Set<string>> {
  if (!teamIds.length) return new Set();
  const rows = unwrap(await getDb().from('slot_payments').select('team_id').eq('stage_id', stageId).in('team_id', teamIds), 'payments.paid') as Array<{ team_id: string }>;
  return new Set(rows.map((r) => r.team_id));
}
