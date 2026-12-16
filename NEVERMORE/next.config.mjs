/** @type {import("next").NextConfig} */
const supabaseHost = (() => {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : undefined;
  } catch {
    return undefined;
  }
})();

const nextConfig = {
  // Сборка для Docker на VPS: минимальный сервер в .next/standalone
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    instrumentationHook: true,
    // Нативная отрисовка картинок таблиц: не собирать вебпаком, грузить из node_modules
    serverComponentsExternalPackages: ['@napi-rs/canvas'],
    // Загрузка баннеров до 5 МБ (SEC-9: точный лимит проверяет сервер по типу файла)
    serverActions: { bodySizeLimit: '6mb' },
  },
  images: {
    remotePatterns: supabaseHost ? [{ protocol: 'https', hostname: supabaseHost, pathname: '/storage/v1/object/public/**' }] : [],
  },
};

export default nextConfig;
