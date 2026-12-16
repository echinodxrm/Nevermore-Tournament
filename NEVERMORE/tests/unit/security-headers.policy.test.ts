import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSecurityHeaders, isTmaPath } from '../../src/lib/security/security-headers.policy.ts';

const base = { nonce: 'bm9uY2U=', isDev: false, isHttps: true };

test('обычные страницы: встраивание запрещено, скрипт Telegram не разрешён', () => {
  const h = buildSecurityHeaders({ ...base, pathname: '/events/cup' });
  const csp = h['Content-Security-Policy'] ?? '';
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(csp.includes('telegram.org'), false);
  assert.equal(h['X-Frame-Options'], 'DENY');
  assert.match(csp, /'nonce-bm9uY2U='/);
  assert.equal(csp.includes("'unsafe-eval'"), false);
  assert.ok(h['Strict-Transport-Security']);
  assert.equal(h['X-Content-Type-Options'], 'nosniff');
});

test('Mini App (/tma/*): только домены Telegram во frame-ancestors', () => {
  const h = buildSecurityHeaders({ ...base, pathname: '/tma/home' });
  const csp = h['Content-Security-Policy'] ?? '';
  assert.match(csp, /frame-ancestors https:\/\/web\.telegram\.org https:\/\/\*\.telegram\.org/);
  assert.match(csp, /script-src [^;]*https:\/\/telegram\.org/);
  assert.equal(h['X-Frame-Options'], undefined);
});

test('префикс /tma определяется строго по пути', () => {
  assert.equal(isTmaPath('/tma'), true);
  assert.equal(isTmaPath('/tma/x'), true);
  assert.equal(isTmaPath('/tmax'), false);
  assert.equal(isTmaPath('/panel'), false);
});

test('HSTS только для HTTPS и не в разработке', () => {
  assert.equal(buildSecurityHeaders({ ...base, isHttps: false, pathname: '/' })['Strict-Transport-Security'], undefined);
  const dev = buildSecurityHeaders({ ...base, isDev: true, pathname: '/' });
  assert.equal(dev['Strict-Transport-Security'], undefined);
  assert.match(dev['Content-Security-Policy'] ?? '', /'unsafe-eval'/);
});
