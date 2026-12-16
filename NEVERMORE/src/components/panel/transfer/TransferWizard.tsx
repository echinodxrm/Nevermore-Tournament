'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { importTournamentAction, parseAnnouncementAction } from '@/features/transfer/transfer.actions';
import { planSummary, transferPlanSchema, type TransferPlan } from '@/features/transfer/transfer.helpers';

/**
 * Перенос турнира: (1) вставить анонс → ИИ разберёт в план, (2) проверить план, (3) создать черновик.
 * Или сразу загрузить готовый файл плана (.json). Повторный перенос того же турнира откроет уже созданный.
 */
function fmt(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function TransferWizard({ aiReady }: { aiReady: boolean }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [planText, setPlanText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  let plan: TransferPlan | null = null;
  let planError: string | null = null;
  if (planText) {
    try {
      const p = transferPlanSchema.safeParse(JSON.parse(planText));
      if (p.success) plan = p.data;
      else planError = `${p.error.issues[0]?.path.join('.') || 'план'}: ${p.error.issues[0]?.message}`;
    } catch {
      planError = 'Неверный JSON';
    }
  }
  const sum = plan ? planSummary(plan) : null;

  const parse = () =>
    start(async () => {
      setError(null);
      setMessage(null);
      const fd = new FormData();
      fd.set('text', text);
      const r = await parseAnnouncementAction(fd);
      if (r.ok && r.data) setPlanText(JSON.stringify(r.data, null, 2));
      else if (!r.ok) setError(r.error);
    });

  const create = (form: HTMLFormElement) =>
    start(async () => {
      setError(null);
      setMessage(null);
      const fd = new FormData(form);
      if (planText && !(fd.get('planFile') instanceof File && (fd.get('planFile') as File).size > 0)) fd.set('plan', planText);
      const r = await importTournamentAction(fd);
      if (!r.ok) return setError(r.error);
      setMessage(r.message ?? 'Готово');
      if (r.data) router.push(`/panel/tournaments/${r.data.id}/stages`);
    });

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-card border border-line bg-card p-4 md:p-5">
        <h2 className="font-bold">1. Анонс организатора</h2>
        <p className="text-sm text-muted">
          Вставьте текст анонса или страницы турнира: название, фонд, стадии, группы и время по МСК. Команды и результаты не переносятся — только структура.
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          maxLength={12000}
          placeholder={'MOON LIGHT TOURNAMENT\nФонд $110\nQualifications 4–7 дек., 1–6 места проходят\n18:00 4 дек. Группа A …'}
          className="w-full rounded-2xl border border-line bg-raised p-3 text-sm focus:border-accent focus:outline-none"
          aria-label="Текст анонса"
        />
        <button
          type="button"
          onClick={parse}
          disabled={!aiReady || pending || text.trim().length < 30}
          className="min-h-11 rounded-2xl bg-accent px-5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? 'Разбираем…' : 'Разобрать через ИИ'}
        </button>
        {!aiReady && <p className="text-xs text-warn">ИИ не настроен (нет ANTHROPIC_API_KEY). Можно загрузить готовый файл плана ниже.</p>}
      </section>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          create(e.currentTarget);
        }}
        className="space-y-4 rounded-card border border-line bg-card p-4 md:p-5"
      >
        <h2 className="font-bold">2. Проверьте план и создайте черновик</h2>
        {sum && plan && (
          <div className="rounded-2xl border border-ok/30 bg-ok/5 p-3 text-sm">
            <p className="font-semibold">{plan.title}</p>
            <p className="text-muted">
              {plan.prizeText ?? 'фонд не указан'} · стадий {sum.stages} · групп {sum.groups} · {fmt(sum.first)} — {fmt(sum.last)} МСК
            </p>
            <ul className="mt-2 space-y-0.5 text-xs text-muted">
              {plan.stages.map((s, i) => (
                <li key={i}>
                  {s.name}: {s.groups.length} гр., {s.gamesCount} игр{s.advancePerGroup ? `, проходят ${s.advancePerGroup}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">План (JSON)</span>
          <textarea
            value={planText}
            onChange={(e) => setPlanText(e.target.value)}
            rows={planText ? 14 : 4}
            spellCheck={false}
            className="w-full rounded-2xl border border-line bg-raised p-3 font-mono text-xs focus:border-accent focus:outline-none"
          />
          {planError && <span className="block text-xs text-danger">{planError}</span>}
        </label>
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">…или файл плана (.json)</span>
          <input name="planFile" type="file" accept="application/json,.json" className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white" />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">Шапка турнира</span>
          <input name="banner" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white" />
        </label>
        <button type="submit" disabled={pending} className="min-h-11 rounded-2xl bg-accent px-5 text-sm font-semibold text-white disabled:opacity-50">
          {pending ? 'Создаём…' : 'Создать черновик'}
        </button>
        <p className="text-xs text-muted">Турнир создаётся черновиком: на сайте его не видно, пока вы не нажмёте «Опубликовать». Повторный перенос того же турнира откроет уже созданный.</p>
      </form>

      {(error || message) && (
        <p role="status" className={`rounded-xl px-3 py-2 text-sm ${error ? 'bg-danger/10 text-danger' : 'bg-ok/10 text-ok'}`}>
          {error ?? message}
        </p>
      )}
    </div>
  );
}
