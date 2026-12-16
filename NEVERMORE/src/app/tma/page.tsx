import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getServerEnv } from '@/config/env.config';
import { TELEGRAM_WEB_APP_SCRIPT } from '@/lib/security/security-headers.policy';
import { TmaApp } from '@/components/tma/TmaApp';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Mini App', robots: { index: false, follow: false } };

/**
 * Mini App (E.5). Скрипт Telegram грузится с nonce этого запроса — CSP для /tma разрешает
 * только telegram.org и собственные скрипты. Вход — по initData через /api/tma/session.
 */
export default function TmaPage() {
  const nonce = headers().get('x-nonce') ?? undefined;
  return (
    <>
      <script src={TELEGRAM_WEB_APP_SCRIPT} nonce={nonce} async />
      <TmaApp botUsername={getServerEnv().TELEGRAM_BOT_USERNAME} />
    </>
  );
}
