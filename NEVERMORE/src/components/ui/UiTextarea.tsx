import type { TextareaHTMLAttributes } from 'react';

export function UiTextarea({ label, name, hint, id, rows = 3, ...rest }: { label: string; name: string; hint?: string } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'name'>) {
  const inputId = id ?? `f-${name}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-white/90">
        {label}
      </label>
      <textarea
        id={inputId}
        name={name}
        rows={rows}
        aria-describedby={hint ? `${inputId}-hint` : undefined}
        className="w-full rounded-xl border border-line bg-black/30 px-4 py-3 text-sm text-white outline-none transition duration-200 placeholder:text-muted/60 hover:border-white/20 focus:border-accent focus:bg-black/40 focus:ring-4 focus:ring-accent/15"
        {...rest}
      />
      {hint && (
        <p id={`${inputId}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
