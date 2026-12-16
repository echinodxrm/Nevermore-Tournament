import Link from 'next/link';
import { NevermoreLogo } from '@/components/brand/NevermoreLogo';
import { NavIcon } from '@/components/layout/NavIcon';
import { uiButtonClass } from '@/components/ui/UiButton';
import { CommandPalette } from '@/components/panel/CommandPalette';

export function PanelTopHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-bg/75 pt-[var(--safe-top)] backdrop-blur-xl">
      <div className="flex h-14 items-center gap-3 px-4 md:px-8">
        <Link href="/panel" className="md:hidden" aria-label="Главная панели">
          <NevermoreLogo size={28} />
        </Link>
        <CommandPalette />
        <div className="ml-auto flex items-center gap-2">
          <Link href="/" className={uiButtonClass('ghost', 'min-h-9 px-3 text-xs md:text-sm')}>
            Вид зрителя
          </Link>
          <Link href="/panel/profile" aria-label="Профиль" className={uiButtonClass('subtle', 'min-h-9 px-2.5 md:hidden')}>
            <NavIcon name="profile" />
          </Link>
        </div>
      </div>
    </header>
  );
}
