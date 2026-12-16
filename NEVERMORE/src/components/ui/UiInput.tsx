import type { InputHTMLAttributes } from 'react';

type Props = {
  label: string;
  name: string;
  hint?: string;
  error?: string;
  hideLabel?: boolean;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'name'>;

export function UiInput({ label, name, hint, error, hideLabel = false, id, className = '', ...rest }: Props) {
  const inputId = id ?? `f-${name}`;
  const describedBy = [hint ? `${inputId}-hint` : null, error ? `${inputId}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={inputId} className={hideLabel ? 'sr-only' : 'block text-sm font-medium text-white/90'}>
        {label}
      </label>
      <input
        id={inputId}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-11 w-full rounded-xl border bg-black/30 px-4 py-3 text-sm text-white outline-none transition duration-200 placeholder:text-muted/60 hover:border-white/20 focus:border-accent focus:bg-black/40 focus:ring-4 focus:ring-accent/15 ${error ? 'border-danger' : 'border-line'}`}
        {...rest}
      />
      {hint && !error && (
        <p id={`${inputId}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${inputId}-error`} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
