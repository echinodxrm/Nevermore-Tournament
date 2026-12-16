import Link from 'next/link';
import { ZoneMark } from '@/components/brand/ZoneMark';
import { uiButtonClass } from '@/components/ui/UiButton';
import { getDict } from '@/lib/i18n/i18n.server';

/** 404: «вы вне зоны» — страница за пределами безопасного круга. */
export default function NotFound() {
  const t = getDict().notFound;
  return (
    <main id="main" className="relative flex min-h-screen flex-col items-center justify-center gap-6 overflow-hidden p-6 text-center">
      <ZoneMark size={180} animated className="animate-fade-in" />
      <div className="animate-rise space-y-3 [animation-delay:200ms]">
        <div className="font-display text-display-xl font-black leading-none text-white/90">404</div>
        <h1 className="font-display text-display-sm font-extrabold">{t.title}</h1>
        <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted">{t.text}</p>
      </div>
      <div className="flex animate-rise gap-2 [animation-delay:320ms]">
        <Link href="/" className={uiButtonClass('primary', 'px-6')}>
          {t.home}
        </Link>
        <Link href="/events" className={uiButtonClass('ghost')}>
          {t.events}
        </Link>
      </div>
    </main>
  );
}
