'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { uiButtonClass } from '@/components/ui/UiButton';
import { pollViewerLoginAction, startViewerLoginAction } from '@/features/viewer/viewer.actions';

/**
 * Вход через бота: открываем t.me/<бот>?start=login_…, человек жмёт «Старт», страница
 * раз в 2 секунды спрашивает сервер, подтвердил ли бот. Пароля и данных Telegram сайт не видит.
 */
export function TgLoginButton({ label = 'Войти через Telegram' }: { label?: string }) {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'starting' | 'waiting' | 'expired' | 'error'>('idle');
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  async function start() {
    setState('starting');
    setError(null);
    const res = await startViewerLoginAction();
    if (!res.ok || !res.data) {
      setState('error');
      setError(res.ok ? 'Не получилось' : res.error);
      return;
    }
    setLink(res.data.link);
    window.open(res.data.link, '_blank', 'noopener');
    setState('waiting');
    const startedAt = Date.now();
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      if (Date.now() - startedAt > 10 * 60_000) {
        if (timer.current) clearInterval(timer.current);
        setState('expired');
        return;
      }
      const poll = await pollViewerLoginAction();
      if (poll.ok && poll.data?.status === 'done') {
        if (timer.current) clearInterval(timer.current);
        router.refresh();
      } else if (poll.ok && poll.data?.status === 'expired') {
        if (timer.current) clearInterval(timer.current);
        setState('expired');
      }
    }, 2000);
  }

  return (
    <div className="space-y-3">
      <button type="button" onClick={start} disabled={state === 'starting'} className={uiButtonClass('primary', 'w-full sm:w-auto')}>
        {state === 'starting' ? 'Готовим ссылку…' : state === 'waiting' ? 'Открыть бота ещё раз' : label}
      </button>
      {state === 'waiting' && link && (
        <p role="status" className="text-sm text-muted">
          В Telegram нажмите «Старт» у бота — эта страница обновится сама.{' '}
          <a href={link} target="_blank" rel="noopener noreferrer" className="text-accent-text underline">
            Не открылся бот?
          </a>
        </p>
      )}
      {state === 'expired' && <p className="text-sm text-warn">Ссылка устарела. Нажмите кнопку ещё раз.</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
