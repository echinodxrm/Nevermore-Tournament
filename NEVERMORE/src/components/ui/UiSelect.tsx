import type { SelectHTMLAttributes } from 'react';

type Props = {
  label: string;
  name: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  hint?: string;
  error?: string;
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'name'>;

export function UiSelect({ label, name, options, hint, error, id, ...rest }: Props) {
  const selectId = id ?? `f-${name}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={selectId} className="block text-sm font-medium text-white/90">
        {label}
      </label>
      <div className="relative">
        <select
          id={selectId}
          name={name}
          aria-invalid={error ? true : undefined}
          className={`min-h-11 w-full appearance-none rounded-xl border bg-black/30 py-3 pl-4 pr-10 text-sm text-white outline-none transition duration-200 hover:border-white/20 focus:border-accent focus:bg-black/40 focus:ring-4 focus:ring-accent/15 ${error ? 'border-danger' : 'border-line'}`}
          {...rest}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} className="bg-card">
              {o.label}
            </option>
          ))}
        </select>
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted">
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
