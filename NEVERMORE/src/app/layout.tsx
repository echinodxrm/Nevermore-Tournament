import type { Metadata, Viewport } from 'next';
import './globals.css';
import { getLocale } from '@/lib/i18n/i18n.server';
import { getAppearance } from '@/features/appearance/appearance.service';
import { SeasonDecor } from '@/components/appearance/SeasonDecor';

// Шрифты задаются в globals.css (--font-body, --font-display): без загрузки с Google во время сборки,
// чтобы сборка не зависела от доступа к fonts.googleapis.com.

/**
 * Абсолютные ссылки превью (Open Graph) строятся от публичного адреса сайта.
 * Читаем переменную напрямую, без проверки окружения: при сборке в Docker секретов нет,
 * и страница 404 собирается заранее.
 */
export function generateMetadata(): Metadata {
  let metadataBase: URL | undefined;
  try {
    metadataBase = process.env.APP_BASE_URL ? new URL(process.env.APP_BASE_URL) : undefined;
  } catch {
    metadataBase = undefined;
  }
  return { ...(metadataBase ? { metadataBase } : {}), ...baseMetadata };
}

const baseMetadata: Metadata = {
  title: { default: 'Nevermore — турниры PUBG Mobile', template: '%s · Nevermore' },
  description: 'Турниры PUBG Mobile: расписание, группы, команды и результаты.',
  applicationName: 'Nevermore',
  openGraph: { type: 'website', siteName: 'Nevermore', images: [{ url: '/brand/nevermore-logo-512.png', width: 512, height: 512 }] },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#09070A',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Сезонная тема: акцентный цвет (CSS-переменные) и украшения — на сайте, в панели и в Mini App
  const { theme } = await getAppearance();
  return (
    <html lang={getLocale()} data-theme={theme}>
      <body className="min-h-screen bg-bg font-sans text-white antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold">
          {getLocale() === 'en' ? 'Skip to content' : 'К содержимому'}
        </a>
        <SeasonDecor theme={theme} />
        {children}
      </body>
    </html>
  );
}
