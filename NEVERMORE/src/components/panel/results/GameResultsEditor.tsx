'use client';

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from 'react';
import { TeamAvatar } from '@/components/public/TeamAvatar';
import { uiButtonClass } from '@/components/ui/UiButton';
import { saveGameResultsAction } from '@/features/results/results.actions';
import { validateGameRows, type DraftResultRow, type RowErrors } from '@/features/results/results.validation';
import { formatPoints } from '@/lib/helpers.format';
import { ResultsImportPanel, type OcrInfo } from '@/components/panel/results/ResultsImportPanel';
import type { ImportPreview } from '@/features/import/results-import.service';

export type EditorTeam = { id: string; name: string; tag: string; logoUrl: string | null; former: boolean };

type Draft = { baseRevision: number; rows: DraftResultRow[]; note: string; savedAt: string };

function draftKey(matchId: string): string {
  return `nm-results-draft:${matchId}`;
}

/** localStorage может быть недоступен (приватный режим, iframe): черновик — удобство, не гарантия. */
function readDraft(matchId: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(matchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Draft;
    return Array.isArray(parsed.rows) && typeof parsed.baseRevision === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

function writeDraft(matchId: string, draft: Draft | null): void {
  try {
    if (draft) window.localStorage.setItem(draftKey(matchId), JSON.stringify(draft));
    else window.localStorage.removeItem(draftKey(matchId));
  } catch {
    // без черновика — работа продолжается
  }
}

const cellString = (v: string | number | null) => (v === null ? '' : String(v));

/**
 * Ввод результатов одной игры (5C): места (PP) и киллы (KP) по командам, «не играла»,
 * навигация стрелками/Enter, автосохранение черновика в браузере, проверка до отправки.
 */
export function GameResultsEditor({
  tournamentId,
  groupId,
  matchId,
  gameNumber,
  revision,
  initialRows,
  initialNote,
  teams,
  maxTeamKills,
  requiredTeamIds,
  placementPoints,
  killPoints,
  canEdit,
  ocr,
}: {
  tournamentId: string;
  groupId: string;
  matchId: string;
  gameNumber: number;
  revision: number;
  initialRows: DraftResultRow[];
  initialNote: string;
  teams: EditorTeam[];
  maxTeamKills: number;
  requiredTeamIds: string[];
  placementPoints: number[];
  killPoints: number;
  canEdit: boolean;
  ocr: OcrInfo;
}) {
  const ids = useId();
  const [rows, setRows] = useState<DraftResultRow[]>(initialRows);
  const [note, setNote] = useState(initialNote);
  const [rowErrors, setRowErrors] = useState<RowErrors>({});
  const [message, setMessage] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [staleDraft, setStaleDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  // Строки из импорта: id для отметки «подтверждено» и спорные строки для подсветки
  const [importId, setImportId] = useState<string | null>(null);
  const [disputed, setDisputed] = useState<Map<string, string>>(new Map());
  const [pending, startTransition] = useTransition();
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const restoreChecked = useRef(false);
  const syncedRevision = useRef(revision);

  // Ревизия на сервере сменилась (откат, правка в другой вкладке, наше сохранение) —
  // показываем то, что теперь сохранено в БД
  useEffect(() => {
    if (revision === syncedRevision.current) return;
    syncedRevision.current = revision;
    setRows(initialRows);
    setNote(initialNote);
    setRowErrors({});
    setDirty(false);
    writeDraft(matchId, null);
    setMessage((prev) => (prev?.tone === 'ok' ? prev : { tone: 'info', text: `Показана ревизия ${revision}` }));
  }, [revision, initialRows, initialNote, matchId]);

  // Восстановление черновика (один раз на открытие): той же ревизии — сразу, другой — по кнопке
  useEffect(() => {
    if (!canEdit || restoreChecked.current) return;
    restoreChecked.current = true;
    const draft = readDraft(matchId);
    if (!draft) return;
    if (draft.baseRevision === revision) {
      setRows(draft.rows.filter((r) => teams.some((t) => t.id === r.teamId)));
      setNote(draft.note);
      setDirty(true);
      setMessage({ tone: 'info', text: `Восстановлен несохранённый черновик (${new Date(draft.savedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })})` });
    } else {
      setStaleDraft(draft);
    }
  }, [matchId, revision, canEdit, teams]);

  useEffect(() => {
    if (!dirty || !canEdit) return;
    const timer = setTimeout(() => writeDraft(matchId, { baseRevision: revision, rows, note, savedAt: new Date().toISOString() }), 400);
    return () => clearTimeout(timer);
  }, [rows, note, dirty, matchId, revision, canEdit]);

  function update(teamId: string, patch: Partial<DraftResultRow>) {
    setDirty(true);
    setRows((prev) => prev.map((r) => (r.teamId === teamId ? { ...r, ...patch } : r)));
    if (rowErrors[teamId]) setRowErrors((prev) => ({ ...prev, [teamId]: {} }));
    if (disputed.has(teamId))
      setDisputed((prev) => {
        const next = new Map(prev);
        next.delete(teamId);
        return next;
      });
  }

  function applyImport(preview: ImportPreview) {
    const byTeam = new Map(preview.rows.map((r) => [r.teamId, r]));
    setRows((prev) =>
      prev.map((r) => {
        const got = byTeam.get(r.teamId);
        if (!got) return r;
        return got.absent ? { ...r, place: '', kills: '', absent: true } : { ...r, place: got.place === null ? '' : String(got.place), kills: got.kills === null ? '' : String(got.kills), absent: false };
      }),
    );
    setDisputed(new Map(preview.rows.filter((r) => r.disputed).map((r) => [r.teamId, r.reason ?? 'проверьте'])));
    setImportId(preview.importId);
    setRowErrors({});
    setDirty(true);
    setMessage({ tone: 'info', text: 'Строки заполнены из импорта — проверьте подсвеченные и сохраните игру' });
  }

  function focusCell(index: number, field: 'place' | 'kills') {
    const row = rows[index];
    if (!row) return;
    const el = inputs.current.get(`${row.teamId}:${field}`);
    el?.focus();
    el?.select();
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>, index: number, field: 'place' | 'kills') {
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      focusCell(index + 1, field);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCell(index - 1, field);
    }
  }

  function sortByPlace() {
    setRows((prev) =>
      [...prev].sort((a, b) => {
        if (a.absent !== b.absent) return a.absent ? 1 : -1;
        const pa = Number(a.place) || Number.POSITIVE_INFINITY;
        const pb = Number(b.place) || Number.POSITIVE_INFINITY;
        return pa - pb;
      }),
    );
  }

  function save() {
    setMessage(null);
    const check = validateGameRows(rows, { requiredTeamIds, maxTeamKills });
    if (!check.ok) {
      setRowErrors(check.rowErrors);
      setMessage({ tone: 'error', text: check.formError ?? 'Проверьте строки' });
      return;
    }
    setRowErrors({});
    startTransition(async () => {
      const res = await saveGameResultsAction({ tournamentId, groupId, matchId, expectedRevision: revision, note: note.trim() || null, rows, importId });
      if (res.ok) {
        writeDraft(matchId, null);
        setDirty(false);
        setImportId(null);
        setDisputed(new Map());
        setMessage({ tone: 'ok', text: res.message });
      } else {
        if (res.rowErrors) setRowErrors(res.rowErrors);
        setMessage({ tone: 'error', text: res.error });
      }
    });
  }

  const teamById = new Map(teams.map((t) => [t.id, t]));
  const playedCount = rows.filter((r) => !r.absent).length;

  return (
    <section aria-label={`Результаты игры ${gameNumber}`} className="space-y-4">
      {staleDraft && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
          <span className="flex-1">Есть черновик для ревизии {staleDraft.baseRevision}, а сейчас уже ревизия {revision}: кто-то сохранил результаты после вас.</span>
          <button
            type="button"
            className={uiButtonClass('ghost')}
            onClick={() => {
              setRows(staleDraft.rows.filter((r) => teams.some((t) => t.id === r.teamId)));
              setNote(staleDraft.note);
              setDirty(true);
              setStaleDraft(null);
            }}
          >
            Открыть черновик
          </button>
          <button
            type="button"
            className={uiButtonClass('subtle')}
            onClick={() => {
              writeDraft(matchId, null);
              setStaleDraft(null);
            }}
          >
            Удалить черновик
          </button>
        </div>
      )}

      {canEdit && (
        <ResultsImportPanel
          tournamentId={tournamentId}
          groupId={groupId}
          matchId={matchId}
          gameNumber={gameNumber}
          teams={teams.filter((t) => !t.former).map((t) => ({ tag: t.tag, name: t.name }))}
          ocr={ocr}
          onApply={applyImport}
        />
      )}

      <div className="overflow-x-auto rounded-card border border-line">
        <table className="w-full min-w-[520px] text-sm">
          <caption className="sr-only">Места и киллы команд в игре {gameNumber}</caption>
          <thead className="bg-raised text-xs uppercase tracking-wider text-muted">
            <tr>
              <th scope="col" className="px-3 py-3 text-left">Команда</th>
              <th scope="col" className="w-24 px-2 py-3 text-center" title="Место (Placement)">PP / Место</th>
              <th scope="col" className="w-24 px-2 py-3 text-center" title="Киллы">KP / Киллы</th>
              <th scope="col" className="w-20 px-2 py-3 text-center">Очки</th>
              <th scope="col" className="w-24 px-2 py-3 text-center">Не играла</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/60">
            {rows.map((r, index) => {
              const team = teamById.get(r.teamId);
              const err = rowErrors[r.teamId];
              const placeNum = Number(r.place);
              const killsNum = Number(r.kills);
              const points =
                !r.absent && Number.isInteger(placeNum) && placeNum >= 1 && Number.isInteger(killsNum) && killsNum >= 0
                  ? (placementPoints[placeNum - 1] ?? 0) + killsNum * killPoints
                  : null;
              const label = team ? `[${team.tag}] ${team.name}` : 'Команда';
              return (
                <tr key={r.teamId} className={err?.place || err?.kills ? 'bg-danger/10' : disputed.has(r.teamId) ? 'bg-warn/10' : r.absent ? 'opacity-60' : ''}>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <TeamAvatar tag={team?.tag ?? '?'} logoUrl={team?.logoUrl ?? null} size={28} />
                      <div className="min-w-0">
                        <div className="truncate font-semibold">
                          <span className="text-hi">[{team?.tag}]</span> {team?.name}
                        </div>
                        {team?.former && <div className="text-xs text-muted">заменена после игры</div>}
                        {(err?.place || err?.kills) && <div className="text-xs text-danger">{[err.place, err.kills].filter(Boolean).join(' · ')}</div>}
                        {!err?.place && !err?.kills && disputed.has(r.teamId) && <div className="text-xs text-warn">Проверьте: {disputed.get(r.teamId)}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      ref={(el) => {
                        if (el) inputs.current.set(`${r.teamId}:place`, el);
                        else inputs.current.delete(`${r.teamId}:place`);
                      }}
                      aria-label={`Место: ${label}`}
                      aria-invalid={err?.place ? true : undefined}
                      inputMode="numeric"
                      maxLength={3}
                      disabled={!canEdit || r.absent}
                      value={cellString(r.place)}
                      onChange={(e) => update(r.teamId, { place: e.target.value.replace(/[^\d]/g, '') })}
                      onKeyDown={(e) => onKey(e, index, 'place')}
                      className={`min-h-11 w-full rounded-xl border bg-bg/60 px-2 text-center tabular-nums outline-none focus:border-accent ${err?.place ? 'border-danger' : 'border-line'}`}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      ref={(el) => {
                        if (el) inputs.current.set(`${r.teamId}:kills`, el);
                        else inputs.current.delete(`${r.teamId}:kills`);
                      }}
                      aria-label={`Киллы: ${label}`}
                      aria-invalid={err?.kills ? true : undefined}
                      inputMode="numeric"
                      maxLength={3}
                      disabled={!canEdit || r.absent}
                      value={cellString(r.kills)}
                      onChange={(e) => update(r.teamId, { kills: e.target.value.replace(/[^\d]/g, '') })}
                      onKeyDown={(e) => onKey(e, index, 'kills')}
                      className={`min-h-11 w-full rounded-xl border bg-bg/60 px-2 text-center tabular-nums outline-none focus:border-accent ${err?.kills ? 'border-danger' : 'border-line'}`}
                    />
                  </td>
                  <td className="px-2 py-2 text-center font-bold tabular-nums">{points === null ? '—' : formatPoints(points)}</td>
                  <td className="px-2 py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Не играла: ${label}`}
                      disabled={!canEdit}
                      checked={r.absent}
                      onChange={(e) => update(r.teamId, { absent: e.target.checked })}
                      className="h-5 w-5 accent-accent"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Сыграли: {playedCount} — места от 1 до {Math.max(playedCount, 1)}, у каждой команды своё. Киллы от 0 до {maxTeamKills}. Стрелки ↑↓ и Enter переходят между строками.
      </p>

      <div className="space-y-1.5">
        <label htmlFor={`${ids}-note`} className="block text-sm font-medium">
          Заметка
        </label>
        <textarea
          id={`${ids}-note`}
          value={note}
          disabled={!canEdit}
          maxLength={500}
          rows={2}
          onChange={(e) => {
            setDirty(true);
            setNote(e.target.value);
          }}
          placeholder="Например: игра переиграна из-за краша сервера"
          className="w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 text-sm outline-none focus:border-accent"
        />
      </div>

      {message && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3 text-sm ${message.tone === 'ok' ? 'border-ok/30 bg-ok/10 text-ok' : message.tone === 'error' ? 'border-danger/30 bg-danger/10 text-danger' : 'border-line bg-raised text-white'}`}
        >
          {message.text}
        </p>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={save} disabled={pending} aria-busy={pending} className={uiButtonClass('primary')}>
            {pending ? 'Сохраняем…' : 'Сохранить игру'}
          </button>
          <button type="button" onClick={sortByPlace} className={uiButtonClass('ghost')}>
            Упорядочить по месту
          </button>
          {dirty && <span className="self-center text-xs text-muted">Черновик сохраняется в этом браузере</span>}
        </div>
      )}
    </section>
  );
}
