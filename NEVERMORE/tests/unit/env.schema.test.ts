import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EnvValidationError, parseServerEnv } from '../../src/config/env.schema.ts';

const valid = {
  APP_BASE_URL: 'https://nevermore.gg',
  NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-very-secret-value',
  SESSION_SECRET: 'a'.repeat(48),
  INTERNAL_API_SECRET: 'b'.repeat(48),
  TELEGRAM_BOT_TOKEN: '1234567890:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw',
  TELEGRAM_BOT_USERNAME: 'nevermore_bot',
};

test('env: валидное окружение и значения по умолчанию', () => {
  const env = parseServerEnv(valid);
  assert.equal(env.TMA_INITDATA_MAX_AGE_SECONDS, 3600);
  assert.equal(env.SESSION_TTL_HOURS, 168);
  assert.equal(env.TRUST_PROXY_HEADERS, false);
});

test('env: отсутствующие переменные перечислены по имени, значения не раскрываются', () => {
  const { SESSION_SECRET: _s, ...rest } = valid;
  try {
    parseServerEnv({ ...rest, SUPABASE_SERVICE_ROLE_KEY: 'short' });
    assert.fail('ожидалась ошибка');
  } catch (error) {
    assert.ok(error instanceof EnvValidationError);
    assert.match(error.message, /SESSION_SECRET/);
    assert.match(error.message, /SUPABASE_SERVICE_ROLE_KEY/);
    assert.equal(error.message.includes('short'), false);
  }
});

test('env: одинаковые секреты запрещены, числа проверяются', () => {
  assert.throws(() => parseServerEnv({ ...valid, INTERNAL_API_SECRET: valid.SESSION_SECRET }), EnvValidationError);
  assert.throws(() => parseServerEnv({ ...valid, TMA_INITDATA_MAX_AGE_SECONDS: '10' }), EnvValidationError);
  assert.equal(parseServerEnv({ ...valid, TRUST_PROXY_HEADERS: 'true' }).TRUST_PROXY_HEADERS, true);
});
