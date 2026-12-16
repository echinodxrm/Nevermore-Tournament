'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { uiButtonClass } from '@/components/ui/UiButton';
import { sendResultsImageAction } from '@/features/templates/templates.actions';

/**
 * Картинка итогов группы: выбор шаблона, превью (тот же PNG, что уйдёт в чат), скачать,
 * отправить в тему через очередь бота. Места, не вошедшие в шаблон, перечисляются заранее.
 */
export function ResultsImageCard({
  tournamentId,
  groupId,
  templates,
  defaultTemplateId,
  bindings,
  canSend,
}: {
  tournamentId: string;
  groupId: string;
  templates: Array<{ id: string; title: string; rows: number }>;
  defaultTemplateId: string | null;
  bindings: Array<{ id: string; label: string }>;
  canSend: boolean;
}) {
  const [templateId, setTemplateId] = useState(defaultTemplateId ?? templates[0]?.id ?? '');
  const [bindingId, setBindingId] = useState(bindings[0]?.id ?? '');
  const [preview, setPreview] = useState<{ url: string; skipped: string; unpublished: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, startSend] = useTransition();

  const query = `tournamentId=${tournamentId}&groupId=${groupId}&templateId=${templateId}`;

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  async function load() {
    if (!templateId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/panel/results-image?${query}`, { cache: 'no-store' });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? 'Не удалось построить картинку');
        return;
      }
      const blob = await res.blob();
      setPreview({ url: URL.createObjectURL(blob), skipped: res.headers.get('X-Nm-Skipped') ?? '', unpublished: Number(res.headers.get('X-Nm-Unpublished') ?? 0) });
    } catch {
      setError('Нет связи с сервером');
    } finally {
      setLoading(false);
    }
  }

  if (templates.length === 0) {
    return (
      <p className="text-sm text-muted">
        Шаблонов пока нет.{' '}
        <Link href="/panel/templates" className="text-accent-text underline">
          Создайте шаблон
        </Link>{' '}
        — свой дизайн или готовый.
      </p>
    );
  }

  const skipped = preview?.skipped ? preview.skipped.split(',') : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[14rem] flex-1 space-y-1.5 text-sm">
          <span className="font-medium">Шаблон</span>
          <select
            value={templateId}
            onChange={(e) => {
              setTemplateId(e.target.value);
              setPreview(null);
            }}
            className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-3 text-white"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} · {t.rows} строк
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={load} disabled={loading || !templateId} className={uiButtonClass('ghost')}>
          {loading ? 'Рисуем…' : preview ? 'Обновить превью' : 'Показать превью'}
        </button>
        <a href={`/api/panel/results-image?${query}&download=1`} className={uiButtonClass('subtle')}>
          Скачать PNG
        </a>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {preview && (
        <div className="space-y-2">
          {skipped.length > 0 && (
            <p className="rounded-2xl border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
              Не вошли места {skipped[0]}–{skipped[skipped.length - 1]}: в шаблоне меньше строк, чем команд.
            </p>
          )}
          {preview.unpublished > 0 && (
            <p className="rounded-2xl border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
              На картинке учтены неопубликованные игры ({preview.unpublished}). На сайте зрители их пока не видят.
            </p>
          )}
          <img src={preview.url} alt="Превью картинки итогов" className="max-h-[70vh] w-auto rounded-2xl border border-line" />
        </div>
      )}
      {canSend && (
        <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
          {bindings.length === 0 ? (
            <p className="text-sm text-muted">
              Нет привязанных тем. Отправьте <code className="text-hi">/teamlist</code> или <code className="text-hi">/id</code> в нужной теме чата — или привяжите тему «результаты» на вкладке Telegram.
            </p>
          ) : (
            <>
              <label className="min-w-[14rem] flex-1 space-y-1.5 text-sm">
                <span className="font-medium">Отправить в тему</span>
                <select value={bindingId} onChange={(e) => setBindingId(e.target.value)} className="min-h-11 w-full rounded-2xl border border-line bg-bg/60 px-3 text-white">
                  {bindings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={sending || !bindingId || !templateId}
                onClick={() =>
                  startSend(async () => {
                    const r = await sendResultsImageAction({ tournamentId, groupId, templateId, bindingId });
                    setMessage(r.ok ? { ok: true, text: r.message ?? 'Отправлено' } : { ok: false, text: r.error });
                  })
                }
                className={uiButtonClass('primary')}
              >
                {sending ? 'Отправляем…' : 'Отправить в Telegram'}
              </button>
            </>
          )}
          {message && (
            <p role="status" className={`w-full text-sm ${message.ok ? 'text-ok' : 'text-danger'}`}>
              {message.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
