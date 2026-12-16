import type { ReactNode } from 'react';
import { ZoneMark } from '@/components/brand/ZoneMark';

/** Пустое состояние: что здесь появится и что сделать сейчас. */
export function StateEmpty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-line bg-white/[0.015] px-6 py-12 text-center">
      <ZoneMark size={56} />
      <div className="font-display text-xl font-bold tracking-tight">{title}</div>
      {hint && <p className="max-w-md text-sm leading-relaxed text-muted">{hint}</p>}
      {action}
    </div>
  );
}
