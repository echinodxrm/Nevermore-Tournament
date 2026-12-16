import type { InputHTMLAttributes } from 'react';

export function UiCheckbox({ label, hint, name, id, ...rest }: { label: string; hint?: string; name: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'type'>) {
  const inputId = id ?? `f-${name}`;
  return (
    <div className="flex min-h-11 items-start gap-3">
      <input id={inputId} name={name} type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-accent" {...rest} />
      <label htmlFor={inputId} className="text-sm">
        <span className="font-medium text-white">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </label>
    </div>
  );
}
