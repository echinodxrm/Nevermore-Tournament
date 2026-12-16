import Link from 'next/link';
import { UiCard } from '@/components/ui/UiCard';
import { UiBadge } from '@/components/ui/UiBadge';
import { UiSelect } from '@/components/ui/UiSelect';
import { UiPageHeader } from '@/components/ui/UiPageHeader';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { UiCopyButton } from '@/components/ui/UiCopyButton';
import { StateEmpty } from '@/components/states/StateEmpty';
import { requirePageUser } from '@/features/auth/auth.guards';
import { AppError } from '@/lib/app-error.errors';
import { getProofBoard, listProofTournaments, type ProofBoard } from '@/features/proofs/proofs.service';
import { decideRosterAction, linkRosterTeamAction, removeRosterMemberAction } from '@/features/proofs/proofs.actions';
import { formatDateTime } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';

const STATUS = {
  accepted: { label: 'Проход', tone: 'ok' },
  rejected: { label: 'Нет прохода', tone: 'danger' },
  pending: { label: 'Ждём игроков', tone: 'warn' },
} as const;

export default async function PanelProofsPage({ searchParams }: { searchParams: { t?: string; tab?: string } }) {
  const user = await requirePageUser('/panel/proofs');
  const tournaments = await listProofTournaments(user);
  const current = tournaments.find((t) => t.id === searchParams.t) ?? tournaments[0] ?? null;
  let board: ProofBoard | null = null;
  let denied: string | null = null;
  if (current) {
    try {
      board = await getProofBoard(user, current.id);
    } catch (error) {
      if (error instanceof AppError) denied = error.userMessage;
      else throw error;
    }
  }
  const tab = searchParams.tab === 'log' ? 'log' : 'rosters';
  const base = (patch: Record<string, string>) => `/panel/proofs?${new URLSearchParams({ ...(current ? { t: current.id } : {}), tab, ...patch }).toString()}`;
  const problems = board?.rosters.filter((r) => r.status === 'problem').length ?? 0;

  return (
    <div className="space-y-6">
      <UiPageHeader title="Пруфы" hint="Заявки /proof из Telegram: кто на какие каналы подписан, засчитанные составы и решения судьи." />
      {tournaments.length === 0 ? (
        <StateEmpty title="Турниров нет" hint="Пруфы появятся, когда в теме турнира настроят /proof." />
      ) : (
        <nav aria-label="Турнир" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {tournaments.map((t) => (
            <Link
              key={t.id}
              href={`/panel/proofs?t=${t.id}`}
              aria-current={t.id === current?.id ? 'page' : undefined}
              className={`min-h-11 shrink-0 rounded-2xl px-4 py-2.5 text-sm font-medium ${t.id === current?.id ? 'bg-accent text-white' : 'border border-line text-muted hover:text-white'}`}
            >
              {t.title}
            </Link>
          ))}
        </nav>
      )}
      {denied && <p className="rounded-card border border-warn/40 bg-warn/10 p-4 text-sm text-warn">{denied}</p>}

      {board && (
        <>
          {board.settings.length === 0 ? (
            <UiCard className="space-y-2 p-5 text-sm">
              <h2 className="font-bold">Тема для пруфов не настроена</h2>
              <p className="text-muted">
                В теме чата турнира отправьте <code className="text-hi">/proof @канал1 @канал2 min=4 max=10 recheck=30</code>. Бот должен быть администратором каналов — он проверит это сам.
              </p>
            </UiCard>
          ) : (
            <div className="flex flex-wrap gap-2 text-sm">
              {board.settings.map((s, i) => (
                <UiBadge key={i} tone="hi">
                  {s.chatTitle ?? 'Чат'}
                  {s.threadId ? ` · тема #${s.threadId}` : ''}: {s.channels.join(', ')} · минимум {s.min} из до {s.max}
                  {s.recheckMinutes ? ` · перепроверка за ${s.recheckMinutes} мин` : ''}
                </UiBadge>
              ))}
            </div>
          )}

          <nav aria-label="Раздел" className="flex gap-1.5">
            <Link href={base({ tab: 'rosters' })} aria-current={tab === 'rosters' ? 'page' : undefined} className={`min-h-11 rounded-2xl px-4 py-2.5 text-sm font-medium ${tab === 'rosters' ? 'bg-accent text-white' : 'border border-line text-muted'}`}>
              Составы · {board.rosters.length}
              {problems > 0 && <span className="ml-1.5 text-warn">· проблемы {problems}</span>}
            </Link>
            <Link href={base({ tab: 'log' })} aria-current={tab === 'log' ? 'page' : undefined} className={`min-h-11 rounded-2xl px-4 py-2.5 text-sm font-medium ${tab === 'log' ? 'bg-accent text-white' : 'border border-line text-muted'}`}>
              Журнал заявок · {board.attempts.length}
            </Link>
          </nav>

          {tab === 'rosters' ? (
            board.rosters.length === 0 ? (
              <StateEmpty title="Засчитанных составов пока нет" hint="Состав появляется, когда заявка набирает минимум подтверждённых игроков." />
            ) : (
              <ul className="grid gap-3 lg:grid-cols-2">
                {[...board.rosters]
                  .sort((a, b) => (a.status === b.status ? 0 : a.status === 'problem' ? -1 : 1))
                  .map((r) => (
                    <li key={r.id}>
                      <UiCard className={`space-y-3 p-4 ${r.status === 'problem' ? 'border-warn/50' : ''}`}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold">{r.teamName}</span>
                          <UiBadge tone={r.status === 'ok' ? 'ok' : 'warn'}>{r.status === 'ok' ? 'В порядке' : 'Проблемы'}</UiBadge>
                          {r.linkedTeam ? (
                            <UiBadge tone="muted">
                              [{r.linkedTeam.tag}] {r.linkedTeam.name}
                            </UiBadge>
                          ) : (
                            <UiBadge tone="warn">не связан с командой</UiBadge>
                          )}
                          <span className="ml-auto text-xs text-muted">{r.lastRecheckAt ? `перепроверен ${formatDateTime(r.lastRecheckAt)}` : formatDateTime(r.updatedAt)}</span>
                        </div>
                        <ul className="flex flex-wrap gap-1.5">
                          {r.members.map((m) => (
                            <li key={m.telegramUserId} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-3 pr-1 text-sm">
                              {m.username ? `@${m.username}` : `ID ${m.telegramUserId}`}
                              <UiActionForm action={removeRosterMemberAction} submitLabel="×" variant="subtle" confirmLabel="Снять" className="inline-flex" submitClassName="min-h-8 px-2 text-xs">
                                <input type="hidden" name="tournamentId" value={board.tournament.id} />
                                <input type="hidden" name="rosterId" value={r.id} />
                                <input type="hidden" name="telegramUserId" value={m.telegramUserId} />
                              </UiActionForm>
                            </li>
                          ))}
                        </ul>
                        {!r.teamId && r.candidates.length > 0 && (
                          <UiActionForm action={linkRosterTeamAction} submitLabel="Связать" variant="ghost" className="flex flex-wrap items-end gap-2">
                            <input type="hidden" name="tournamentId" value={board.tournament.id} />
                            <input type="hidden" name="rosterId" value={r.id} />
                            <div className="min-w-[12rem] flex-1">
                              <UiSelect id={`link-${r.id}`} label="Команда из библиотеки" name="teamId" options={r.candidates.map((c) => ({ value: c.id, label: `[${c.tag}] ${c.name}` }))} />
                            </div>
                          </UiActionForm>
                        )}
                        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                          {r.status === 'problem' && (
                            <UiActionForm action={decideRosterAction} submitLabel="Принять как есть" variant="ghost" className="flex">
                              <input type="hidden" name="tournamentId" value={board.tournament.id} />
                              <input type="hidden" name="rosterId" value={r.id} />
                              <input type="hidden" name="decision" value="accept" />
                            </UiActionForm>
                          )}
                          <UiActionForm action={decideRosterAction} submitLabel="Освободить состав" variant="subtle" confirmLabel="Снять пруф команды" className="flex">
                            <input type="hidden" name="tournamentId" value={board.tournament.id} />
                            <input type="hidden" name="rosterId" value={r.id} />
                            <input type="hidden" name="decision" value="release" />
                          </UiActionForm>
                        </div>
                      </UiCard>
                    </li>
                  ))}
              </ul>
            )
          ) : board.attempts.length === 0 ? (
            <StateEmpty title="Заявок пока нет" />
          ) : (
            <ul className="space-y-3">
              {board.attempts.map((a) => (
                <li key={a.id}>
                  <UiCard className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{a.teamName}</span>
                      <UiBadge tone={STATUS[a.status].tone}>{a.kind === 'recheck' ? (a.status === 'accepted' ? 'Перепроверка: ок' : 'Перепроверка: проблема') : STATUS[a.status].label}</UiBadge>
                      <span className="tabular-nums text-sm text-muted">
                        {a.valid}/{a.total} (минимум {a.min})
                      </span>
                      <span className="ml-auto text-xs text-muted">{formatDateTime(a.createdAt)}</span>
                    </div>
                    {a.reportPlain && (
                      <details>
                        <summary className="cursor-pointer text-sm text-accent-text">Отчёт</summary>
                        <pre className="mt-2 whitespace-pre-wrap rounded-2xl bg-bg/60 p-3 text-xs leading-relaxed">{a.reportPlain}</pre>
                        <div className="mt-2">
                          <UiCopyButton value={a.reportPlain} label="Скопировать отчёт" />
                        </div>
                      </details>
                    )}
                  </UiCard>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
