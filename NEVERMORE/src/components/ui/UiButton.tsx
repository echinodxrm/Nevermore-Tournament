import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type UiButtonVariant = 'primary' | 'ghost' | 'danger' | 'subtle';

const LOOKS: Record<UiButtonVariant, string> = {
  // Главная кнопка: красный градиент, по наведению — блик слева направо (один проход)
  primary:
    'bg-gradient-to-b from-accent-strong to-accent text-white shadow-glow hover:brightness-110 before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-1/3 before:-translate-x-[120%] before:bg-white/25 before:blur-sm hover:before:animate-sheen',
  ghost: 'border border-line bg-white/[0.02] text-white hover:border-white/25 hover:bg-white/[0.05]',
  danger: 'border border-danger/40 text-danger hover:border-danger/70 hover:bg-danger/10',
  subtle: 'bg-raised text-white hover:bg-line',
};

export function uiButtonClass(variant: UiButtonVariant = 'primary', extra = ''): string {
  return `relative isolate inline-flex min-h-11 select-none items-center justify-center gap-2 overflow-hidden rounded-xl px-4 py-2.5 text-sm font-semibold transition duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ${LOOKS[variant]} ${extra}`;
}

type Props = {
  children: ReactNode;
  href?: string;
  variant?: UiButtonVariant;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children'>;

export function UiButton({ children, href, variant = 'primary', className = '', type = 'button', ...rest }: Props) {
  const cls = uiButtonClass(variant, className);
  if (href) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <button type={type} className={cls} {...rest}>
      {children}
    </button>
  );
}
