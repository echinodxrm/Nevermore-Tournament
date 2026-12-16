import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSameOriginRequest } from '../../src/lib/security/request-origin.guard.ts';

const allowed = ['https://nevermore.gg'];

test('CSRF: свой Origin принимается, чужой — нет', () => {
  assert.equal(isSameOriginRequest({ method: 'POST', origin: 'https://nevermore.gg', referer: null, host: 'nevermore.gg', allowedOrigins: allowed }), true);
  assert.equal(isSameOriginRequest({ method: 'POST', origin: 'https://evil.example', referer: null, host: 'nevermore.gg', allowedOrigins: allowed }), false);
  assert.equal(isSameOriginRequest({ method: 'POST', origin: 'https://nevermore.gg.evil.example', referer: null, host: 'nevermore.gg', allowedOrigins: allowed }), false);
});

test('CSRF: без Origin используется Referer; без обоих — отказ', () => {
  assert.equal(isSameOriginRequest({ method: 'POST', origin: null, referer: 'https://nevermore.gg/panel', host: 'nevermore.gg', allowedOrigins: allowed }), true);
  assert.equal(isSameOriginRequest({ method: 'POST', origin: null, referer: null, host: 'nevermore.gg', allowedOrigins: allowed }), false);
  assert.equal(isSameOriginRequest({ method: 'POST', origin: 'null', referer: null, host: 'nevermore.gg', allowedOrigins: allowed }), false);
});

test('безопасные методы не проверяются', () => {
  assert.equal(isSameOriginRequest({ method: 'GET', origin: 'https://evil.example', referer: null, host: 'x', allowedOrigins: allowed }), true);
});

test('разработка: сайт открыт по 127.0.0.1 при APP_BASE_URL=localhost — принимается только с allowSameHost', () => {
  const dev = ['http://localhost:3000'];
  const req = { method: 'POST', origin: 'http://127.0.0.1:3000', referer: null, host: '127.0.0.1:3000', allowedOrigins: dev };
  assert.equal(isSameOriginRequest(req), false);
  assert.equal(isSameOriginRequest({ ...req, allowSameHost: true }), true);
  // чужой сайт не проходит и в разработке
  assert.equal(isSameOriginRequest({ ...req, origin: 'http://evil.example', allowSameHost: true }), false);
  assert.equal(isSameOriginRequest({ ...req, origin: 'http://127.0.0.1:4000', allowSameHost: true }), false);
});
