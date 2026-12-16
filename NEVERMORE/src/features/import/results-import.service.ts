import 'server-only';
import { getDb, unwrap, unwrapMaybe } from '@/lib/database.client';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { normalizeName } from '@/lib/slug.helpers';
import { PRIVATE_BUCKET } from '@/lib/storage-url.helpers';
import { uploadPrivateFile } from '@/lib/storage-upload.server';
import { processUploadedImage } from '@/lib/image-processing.server';
import { writeAudit } from '@/features/audit/audit.service';
import { requireTournamentAccess } from '@/features/roles/tournament-access.service';
import { loadTournamentPoints } from '@/features/points/points.service';
import { matchTeamLabel, splitTagAndName, type TeamCandidate } from '@/features/teams/team-matching.helpers';
import { buildImportRecords, matchImportRecords, parseDelimited, recordsForGame, type ImportRecord } from '@/features/import/results-import.parser';
import { readXlsxFirstSheet, XlsxError } from '@/features/import/xlsx-reader';
import { googleSheetCsvUrl } from '@/features/import/google-sheet-link';
import { mergeOcrPasses } from '@/features/import/ocr-merge';
import { ocrConfigured, recognizePass } from '@/features/import/gemini-ocr.server';
import type { SessionUser } from '@/features/auth/auth.types';
import type { RequestMeta } from '@/lib/request-context.server';

/**
 * Импорт результатов игры (C.2, C.3): файл/вставка/скриншот → строки редактора.
 * Ничего не сохраняется в результаты: судья видит заполненную таблицу, правит спорное
 * и нажимает «Сохранить игру» — это и есть подтверждение человеком (SEC-12).
 */

export type ImportPreviewRow = { teamId: string; label: string; place: number | null; kills: number | null; absent: boolean; disputed: boolean; reason: string | null };

export type ImportPreview = {
  importId: string | null;
  rows: ImportPreviewRow[];
  unmatched: string[];
  duplicates: string[];
  /** Команды группы, которых нет в файле */
  missing: string[];
  warnings: string[];
  otherGames: number[];
  quota: { used: number; limit: number | null } | null;
};

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TEXT = 100_000;

type GroupTeam = { id: string; name: string; tag: string; name_normalized: string; tag_normalized: string };

async function loadContext(user: SessionUser, tournamentId: string, groupId: string, matchId: string) {
  await requireTournamentAccess(user, tournamentId, 'results.edit');
  const db = getDb();
  const match = unwrapMaybe(
    await db.from('matches').select('id, game_number, group_id').eq('id', matchId).eq('group_id', groupId).eq('tournament_id', tournamentId).maybeSingle(),
    'import.match',
  ) as { id: string; game_number: number; group_id: string } | null;
  if (!match) throw new AppError('not_found', 'Игра не найдена');
  const [slots, played] = await Promise.all([
    db.from('group_slots').select('team_id').eq('group_id', groupId).not('team_id', 'is', null),
    db.from('game_results').select('team_id').eq('match_id', matchId),
  ]);
  const ids = [
    ...new Set([...(unwrap(slots, 'import.slots') as Array<{ team_id: string }>), ...(unwrap(played, 'import.played') as Array<{ team_id: string }>)].map((r) => r.team_id)),
  ];
  const [teamsRes, aliasesRes] = ids.length
    ? await Promise.all([
        db.from('teams').select('id, name, tag, name_normalized, tag_normalized').in('id', ids),
        db.from('team_aliases').select('team_id, alias_normalized').in('team_id', ids),
      ])
    : [null, null];
  const teams = teamsRes ? (unwrap(teamsRes, 'import.teams') as GroupTeam[]) : [];
  const aliases = aliasesRes ? (unwrap(aliasesRes, 'import.aliases') as Array<{ team_id: string; alias_normalized: string }>) : [];
  const candidates: TeamCandidate[] = teams.map((t) => ({
    id: t.id,
    name: t.name,
    tag: t.tag,
    nameNormalized: t.name_normalized,
    tagNormalized: t.tag_normalized,
    aliasesNormalized: aliases.filter((a) => a.team_id === t.id).map((a) => a.alias_normalized),
  }));
  const slotIds = new Set((unwrap(slots, 'import.slots2') as Array<{ team_id: string }>).map((r) => r.team_id));
  return { match, teams, candidates, slotIds };
}

function matcher(candidates: readonly TeamCandidate[]) {
  return (label: string) => {
    const { tag, name } = splitTagAndName(label);
    const full = normalizeName(label);
    // Точное совпадение тега («BR») — частый случай в таблицах судей
    const byTag = candidates.filter((c) => c.tagNormalized === full);
    if (byTag.length === 1) return { teamId: (byTag[0] as TeamCandidate).id, confident: true };
    const m = matchTeamLabel({ full, tag: tag ? normalizeName(tag) : null, name: normalizeName(name) }, candidates);
    return m ? { teamId: m.candidate.id, confident: m.confident } : null;
  };
}

function buildPreview(
  records: ImportRecord[],
  ctx: Awaited<ReturnType<typeof loadContext>>,
  extra: { warnings: string[]; importId: string | null; quota: ImportPreview['quota']; disputedByLabel?: Map<string, string | null> },
): ImportPreview {
  const { records: picked, otherGames } = recordsForGame(records, ctx.match.game_number);
  const res = matchImportRecords(picked, matcher(ctx.candidates));
  const names = new Map(ctx.teams.map((t) => [t.id, `[${t.tag}] ${t.name}`]));
  const got = new Set(res.rows.map((r) => r.teamId));
  const warnings = [...extra.warnings];
  if (otherGames.length) warnings.push(`В файле есть и другие игры (${otherGames.join(', ')}) — взяты строки игры ${ctx.match.game_number}`);
  return {
    importId: extra.importId,
    rows: res.rows.map((r) => {
      const ocrReason = extra.disputedByLabel?.get(r.label) ?? null;
      const reasons = [ocrReason, r.confident ? null : `сопоставлено с «${names.get(r.teamId) ?? '?'}» неуверенно`].filter(Boolean);
      return { teamId: r.teamId, label: r.label, place: r.place, kills: r.kills, absent: r.absent, disputed: reasons.length > 0, reason: reasons.join('; ') || null };
    }),
    unmatched: res.unmatched,
    duplicates: res.duplicates,
    missing: [...ctx.slotIds].filter((id) => !got.has(id)).map((id) => names.get(id) ?? '?'),
    warnings,
    otherGames,
    quota: extra.quota,
  };
}

async function logImport(user: SessionUser, tournamentId: string, matchId: string, source: 'csv' | 'xlsx' | 'paste', preview: ImportPreview): Promise<string> {
  const owner = unwrap(await getDb().from('tournaments').select('owner_id').eq('id', tournamentId).single(), 'import.owner') as { owner_id: string };
  const row = unwrap(
    await getDb()
      .from('result_imports')
      .insert({
        tournament_id: tournamentId,
        match_id: matchId,
        owner_id: owner.owner_id,
        created_by: user.id,
        source,
        status: preview.rows.some((r) => r.disputed) || preview.unmatched.length ? 'needs_review' : 'parsed',
        rows_total: preview.rows.length + preview.unmatched.length + preview.duplicates.length,
        rows_matched: preview.rows.length,
        disputed: preview.rows.filter((r) => r.disputed).length,
      })
      .select('id')
      .single(),
    'import.log',
  ) as { id: string };
  return row.id;
}

/** Файл .csv/.xlsx или текст, вставленный из таблицы. */
export async function importFromTable(
  user: SessionUser,
  input: { tournamentId: string; groupId: string; matchId: string; file: File | null; text: string | null; sheetUrl?: string | null },
): Promise<ImportPreview> {
  const ctx = await loadContext(user, input.tournamentId, input.groupId, input.matchId);
  let rows: string[][];
  let source: 'csv' | 'xlsx' | 'paste';
  if (input.sheetUrl && input.sheetUrl.trim() && !(input.file && input.file.size > 0)) {
    input = { ...input, text: await fetchGoogleSheetCsv(input.sheetUrl) };
  }
  if (input.file && input.file.size > 0) {
    if (input.file.size > MAX_FILE_BYTES) throw new AppError('validation', 'Файл больше 2 МБ');
    const name = input.file.name.toLowerCase();
    const bytes = new Uint8Array(await input.file.arrayBuffer());
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (name.endsWith('.xlsm') || name.endsWith('.xls') || name.endsWith('.xlsb')) throw new AppError('validation', 'Поддерживаются только .xlsx и .csv (файлы с макросами и старый .xls — нет)');
    if (isZip) {
      if (!name.endsWith('.xlsx')) throw new AppError('validation', 'Поддерживаются только .xlsx и .csv');
      try {
        rows = readXlsxFirstSheet(bytes);
      } catch (error) {
        if (error instanceof XlsxError) throw new AppError('validation', error.message);
        logger.warn('import.xlsx_failed', { error: error instanceof Error ? error.message : 'unknown' });
        throw new AppError('validation', 'Не удалось прочитать .xlsx — сохраните таблицу заново или как CSV');
      }
      source = 'xlsx';
    } else {
      if (!name.endsWith('.csv') && !name.endsWith('.txt') && !name.endsWith('.tsv')) throw new AppError('validation', 'Поддерживаются только .xlsx и .csv');
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      if (text.includes('\u0000')) throw new AppError('validation', 'Файл не похож на текстовый CSV');
      rows = parseDelimited(text);
      source = 'csv';
    }
  } else if (input.text && input.text.trim()) {
    if (input.text.length > MAX_TEXT) throw new AppError('validation', 'Слишком много текста — вставьте только таблицу этой игры');
    rows = parseDelimited(input.text);
    source = 'paste';
  } else {
    throw new AppError('validation', 'Выберите файл или вставьте таблицу');
  }
  const parsed = buildImportRecords(rows);
  const preview = buildPreview(parsed.records, ctx, { warnings: parsed.warnings, importId: null, quota: null });
  if (preview.rows.length === 0 && preview.unmatched.length === 0) throw new AppError('validation', parsed.warnings[0] ?? 'Не нашлось строк с командами');
  preview.importId = await logImport(user, input.tournamentId, input.matchId, source, preview);
  return preview;
}

/** Публичная Google Таблица («всем, у кого есть ссылка») → текст CSV выбранного листа. */
async function fetchGoogleSheetCsv(link: string): Promise<string> {
  const url = googleSheetCsvUrl(link);
  if (!url) throw new AppError('validation', 'Нужна ссылка на Google Таблицу: https://docs.google.com/spreadsheets/d/…');
  let res: Response;
  try {
    res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  } catch {
    throw new AppError('validation', 'Google Таблица не ответила. Попробуйте ещё раз');
  }
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.includes('text/csv')) throw new AppError('validation', 'Таблица закрыта. Откройте доступ «Все, у кого есть ссылка» (просмотр) и повторите');
  const text = await res.text();
  if (text.length > MAX_TEXT) throw new AppError('validation', 'Лист слишком большой — оставьте на нём только таблицу игры');
  return text;
}

const QUOTA_ERRORS: Record<string, string> = {
  disabled: 'Распознавание скриншотов не подключено для этого организатора — обратитесь к владельцу площадки',
  quota: 'Лимит распознаваний на этот месяц исчерпан',
  not_found: 'Игра не найдена',
};

/** Скриншот итогов: два прохода Gemini, сведение, сопоставление с командами. */
export async function importFromScreenshot(
  user: SessionUser,
  input: { tournamentId: string; groupId: string; matchId: string; file: File },
  meta: RequestMeta,
): Promise<ImportPreview> {
  if (!ocrConfigured()) throw new AppError('validation', 'Распознавание скриншотов не настроено на площадке');
  const ctx = await loadContext(user, input.tournamentId, input.groupId, input.matchId);
  const image = await processUploadedImage(input.file, 'results_screenshot');
  const start = unwrap(await getDb().rpc('start_screenshot_import', { p_tournament_id: input.tournamentId, p_match_id: input.matchId, p_actor: user.id }), 'import.ocr_start') as {
    ok: boolean;
    id?: string;
    error?: string;
    used?: number;
    limit?: number | null;
  };
  if (!start.ok || !start.id) throw new AppError('validation', QUOTA_ERRORS[start.error ?? ''] ?? 'Распознавание недоступно');
  const importId = start.id;
  const fail = async (message: string) => {
    await getDb().from('result_imports').update({ status: 'failed', error: message.slice(0, 300) }).eq('id', importId);
  };
  try {
    const path = `imports/${importId}.webp`;
    await uploadPrivateFile(PRIVATE_BUCKET, path, image.buffer, 'image/webp');
    await getDb().from('result_imports').update({ file_path: path }).eq('id', importId);
    const hints = ctx.teams.map((t) => `${t.tag} ${t.name}`);
    const [a, b] = await Promise.all([recognizePass(image.buffer, 'image/webp', hints, 1), recognizePass(image.buffer, 'image/webp', hints, 2)]);
    const { maxTeamKills } = await loadTournamentPoints(input.tournamentId);
    const merged = mergeOcrPasses(a.rows, b.rows, { maxKills: maxTeamKills, maxPlace: Math.max(ctx.teams.length, 1) + 2 });
    const records: ImportRecord[] = merged.map((r, i) => ({ line: i + 1, label: r.label, game: null, place: r.place, kills: r.kills, absent: false }));
    const preview = buildPreview(records, ctx, {
      warnings: ['Распознано автоматически: проверьте каждую строку перед сохранением'],
      importId,
      quota: { used: start.used ?? 0, limit: start.limit ?? null },
      disputedByLabel: new Map(merged.map((r) => [r.label, r.disputed ? r.reason : null])),
    });
    await getDb()
      .from('result_imports')
      .update({
        status: 'needs_review',
        raw_response: { pass1: a.raw, pass2: b.raw },
        rows_total: merged.length,
        rows_matched: preview.rows.length,
        disputed: preview.rows.filter((r) => r.disputed).length + preview.unmatched.length,
      })
      .eq('id', importId);
    await writeAudit({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'results.screenshot_recognized',
      objectType: 'match',
      objectId: input.matchId,
      tournamentId: input.tournamentId,
      after: { import: importId, rows: preview.rows.length, disputed: preview.rows.filter((r) => r.disputed).length },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return preview;
  } catch (error) {
    await fail(error instanceof AppError ? error.message : 'Сбой распознавания');
    throw error;
  }
}

/** После сохранения игры: импорт подтверждён человеком. */
export async function markImportApplied(importId: string, matchId: string): Promise<void> {
  const { error } = await getDb().from('result_imports').update({ status: 'applied' }).eq('id', importId).eq('match_id', matchId).neq('status', 'failed');
  if (error) logger.warn('import.mark_applied_failed', { message: error.message });
}

export async function getOcrAvailability(user: SessionUser, tournamentId: string): Promise<{ configured: boolean; used: number; limit: number | null }> {
  await requireTournamentAccess(user, tournamentId, 'results.edit');
  if (!ocrConfigured()) return { configured: false, used: 0, limit: 0 };
  const t = unwrap(await getDb().from('tournaments').select('owner_id').eq('id', tournamentId).single(), 'import.ocr_owner') as { owner_id: string };
  const owner = unwrap(await getDb().from('app_users').select('role, ocr_monthly_limit').eq('id', t.owner_id).single(), 'import.ocr_limit') as { role: string; ocr_monthly_limit: number };
  // Начало месяца по Москве (UTC+3 круглый год)
  const msk = new Date(Date.now() + 3 * 3600_000);
  const startIso = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), 1) - 3 * 3600_000).toISOString();
  const { count } = await getDb().from('result_imports').select('id', { count: 'exact', head: true }).eq('owner_id', t.owner_id).eq('source', 'screenshot').gte('created_at', startIso);
  return { configured: true, used: count ?? 0, limit: owner.role === 'owner' ? null : owner.ocr_monthly_limit };
}
