import { NevermoreLogo } from '@/components/brand/NevermoreLogo';

/** Логотип + название узким шрифтом. */
export function Wordmark({ size = 32, sub }: { size?: number; sub?: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <NevermoreLogo size={size} className="shadow-glow" />
      <span className="leading-none">
        <span className="block font-display text-[1.35rem] font-black tracking-[0.04em]">NEVERMORE</span>
        {sub && <span className="mt-0.5 block text-[11px] font-medium text-muted">{sub}</span>}
      </span>
    </span>
  );
}
