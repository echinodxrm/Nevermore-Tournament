import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Wordmark } from '@/components/brand/Wordmark';
import { BrandGlow } from '@/components/brand/BrandGlow';
import { LoginForm } from '@/components/auth/LoginForm';
import { getCurrentUser } from '@/features/auth/auth.service';
import { safeNextPath } from '@/features/auth/auth.schemas';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Вход для организаторов', robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: { next?: string } }) {
  const next = safeNextPath(searchParams.next);
  if (await getCurrentUser()) redirect(next);
  return (
    <main id="main" className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section aria-hidden className="relative hidden overflow-hidden border-r border-white/[0.06] lg:block">
        <div className="absolute inset-0 opacity-40 [background-image:linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_center,#000_20%,transparent_75%)]" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-accent/25 blur-[110px]" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Wordmark size={36} />
          <BrandGlow size={300} className="relative mx-auto animate-fade-in" />
          <p className="max-w-sm font-display text-display-sm font-extrabold leading-tight">
            Группы, слоты, результаты и бот — всё для турнира в одной панели.
          </p>
        </div>
      </section>
      <section className="flex items-center justify-center p-5">
        <div className="w-full max-w-sm animate-rise space-y-8">
          <div className="space-y-3">
            <div className="lg:hidden">
              <Wordmark size={36} />
            </div>
            <h1 className="font-display text-display-md font-black">Вход для организаторов</h1>
            <p className="text-sm leading-relaxed text-muted">Аккаунты выдаёт владелец платформы. Забыли пароль — напишите ему: сброс завершит все ваши сессии.</p>
          </div>
          <LoginForm next={next === '/panel' ? undefined : next} />
          <Link href="/" className="block text-center text-sm text-muted underline-offset-4 transition-colors hover:text-white hover:underline">
            Вернуться на сайт турниров
          </Link>
        </div>
      </section>
    </main>
  );
}
