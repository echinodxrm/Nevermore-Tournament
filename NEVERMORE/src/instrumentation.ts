/**
 * SEC-19. Проверка окружения при старте сервера Next.js: без критичных переменных
 * процесс завершается с понятной ошибкой (имена переменных без значений).
 * Файл instrumentation.ts — зарезервированное имя Next.js.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  const { parseServerEnv, EnvValidationError } = await import('@/config/env.schema');
  try {
    parseServerEnv(process.env);
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(JSON.stringify({ level: 'error', event: 'env.invalid', issues: error.issues }));
      process.exit(1);
    }
    throw error;
  }
}
