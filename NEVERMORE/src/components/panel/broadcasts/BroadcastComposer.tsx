'use client';

import { useId, useState, useTransition } from 'react';
import { uiButtonClass } from '@/components/ui/UiButton';
import { previewBroadcastAction, sendBroadcastAction } from '@/features/broadcasts/broadcast.actions';
import { BROADCAST_TEXT_MAX, type BroadcastAudience } from '@/features/broadcasts/broadcast.helpers';

type Scope = { id: string; label: string };

/**
 * Рассылка в два шага: «Посчитать получателей» → «Отправить N». Получатели — капитаны
 * с привязанным Telegram, нажавшие /start и не отключившие рассылки.
 */
export function BroadcastComposer({ tournamentId, stages, groups, title }: { tournamentId: string | null; stages: Scope[]; groups: Scope[]; title: string }) {
  const ids = useId();
  const platform = tournamentId === null;
  const [audience, setAudience] = useState<BroadcastAudience>(platform ? 'platform' : 'tournament');
  const [scopeId, setScopeId] = useState<string>('');
  const [text, setText] = useState('');
  const [count, setCount] = useState<{ count: number; limit: number } | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [pending, start] = useTransition();

  const target = { audience, tournamentId, scopeId: audience === 'stage' || audience === 'group' ? scopeId || null : null };
  const reset = () => {
    setCount(null);
    setMessage(null);
  };

  function preview() {
    reset();
    if ((audience === 'stage' || audience === 'group') && !scopeId) {
      setMessage({ tone: 'error', text: audience === 'stage' ? 'Выберите стадию' : 'Выберите группу' });
      return;
    }
    start(async () => {
      const r = await previewBroadcastAction(target);
      if (r.ok && r.data) setCount(r.data);
      else setMessage({ tone: 'error', text: r.ok ? 'Не удалось посчитать' : r.error });
    });
  }

  function send() {
    if (!count) return;
    start(async () => {
      const r = await sendBroadcastAction({ target, text, expected: count.count });
      if (r.ok) {
        setMessage({ tone: 'ok', text: r.message ?? 'Отправлено' });
        setText('');
        setCount(null);
      } else setMessage({ tone: 'error', text: r.error });
    });
  }

  const options: Array<{ value: BroadcastAudience; label: string; disabled?: boolean }> = platform
    ? [{ value: 'platform', label: 'Все, кто писал боту' }]
    : [
        { value: 'tournament', label: 'Капитаны всего турнира' },
        { value: 'stage', label: 'Капитаны стадии', disabled: stages.length === 0 },
        { value: 'group', label: 'Капитаны группы', disabled: groups.length === 0 },
      ];
  const scopes = audience === 'stage' ? stages : audience === 'group' ? groups : [];
  const tooMany = count ? count.count > count.limit : false;

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Кому</legend>
        <div className="flex flex-wrap gap-2">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              disabled={o.disabled}
              aria-pressed={audience === o.value}
              onClick={() => {
                setAudience(o.value);
                setScopeId('');
                reset();
              }}
              className={`min-h-10 rounded-xl px-3 text-sm font-semibold transition disabled:opacity-40 ${audience === o.value ? 'bg-accent text-white' : 'bg-white/[0.04] text-muted hover:text-white'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
        {scopes.length > 0 && (
          <select
            aria-label={audience === 'stage' ? 'Стадия' : 'Группа'}
            value={scopeId}
            onChange={(e) => {
              setScopeId(e.target.value);
              reset();
            }}
            className="min-h-11 w-full rounded-xl border border-line bg-black/30 px-4 text-sm sm:w-80"
          >
            <option value="">{audience === 'stage' ? 'Выберите стадию' : 'Выберите группу'}</option>
            {scopes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        )}
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor={`${ids}-text`} className="block text-sm font-medium">
          Текст
        </label>
        <textarea
          id={`${ids}-text`}
          value={text}
          maxLength={BROADCAST_TEXT_MAX}
          rows={6}
          onChange={(e) => {
            setText(e.target.value);
            setMessage(null);
          }}
          placeholder="Например: Группа A стартует в 18:00 по Москве. ID и пароль бот пришлёт за 15 минут до начала."
          className="w-full rounded-2xl border border-line bg-bg/60 px-4 py-3 text-sm outline-none focus:border-accent"
        />
        <p className="text-xs text-muted">
          Сообщение придёт с заголовком «📣 {title}» и кнопкой «Не присылать рассылки». Ссылки и эмодзи можно, оформление — нет. {text.length}/{BROADCAST_TEXT_MAX}
        </p>
      </div>

      {count && (
        <p role="status" className={`rounded-2xl border px-4 py-3 text-sm ${tooMany ? 'border-warn/30 bg-warn/10 text-warn' : 'border-line bg-raised'}`}>
          {tooMany ? `Получателей ${count.count} — больше лимита одной рассылки (${count.limit}). Выберите стадию или группу.` : `Получат: ${count.count}. Проверьте текст — отменить отправку нельзя.`}
        </p>
      )}
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={`rounded-2xl border px-4 py-3 text-sm ${message.tone === 'ok' ? 'border-ok/30 bg-ok/10 text-ok' : 'border-danger/30 bg-danger/10 text-danger'}`}>
          {message.text}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={preview} disabled={pending || text.trim().length < 5} className={uiButtonClass('ghost')}>
          Посчитать получателей
        </button>
        {count && !tooMany && count.count > 0 && (
          <button type="button" onClick={send} disabled={pending} aria-busy={pending} className={uiButtonClass('primary')}>
            {pending ? 'Ставим в очередь…' : `Отправить ${count.count}`}
          </button>
        )}
      </div>
    </div>
  );
}
