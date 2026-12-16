import type { ReactNode } from 'react';

/** Карточка: тонкая граница-градиент (свет сверху) и мягкая тень. */
export function UiCard({ children, className = '', as: Tag = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article' }) {
  return <Tag className={`nm-edge rounded-card p-4 shadow-card ${className}`}>{children}</Tag>;
}
