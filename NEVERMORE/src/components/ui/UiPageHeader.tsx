import type { ReactNode } from 'react';

/** Заголовок страницы: узкий дисплейный шрифт, подсказка — обычным текстом. eyebrow — короткий контекст (турнир, раздел). */
export function UiPageHeader({ title, hint, actions, eyebrow }: { title: string; hint?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 space-y-2">
        {eyebrow && <div className="text-sm font-medium text-muted">{eyebrow}</div>}
        <h1 className="font-display text-display-md font-extrabold tracking-tight">{title}</h1>
        {hint && <p className="max-w-2xl text-sm leading-relaxed text-muted">{hint}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
