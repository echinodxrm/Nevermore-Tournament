import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { a1, parseServiceAccount, sheetTitle, signJwt } from '../../src/sheets/google-sheets.client.ts';
import { buildPaymentSheet } from '../../src/payments/payment-sheet.service.ts';
import { totalByCurrency } from '../../src/payments/payment.handlers.ts';

test('сервисный аккаунт: JSON или base64, битый ключ — null', () => {
  const json = JSON.stringify({ client_email: 'bot@p.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\\nAAA\\n-----END PRIVATE KEY-----\\n' });
  const sa = parseServiceAccount(json);
  assert.equal(sa?.client_email, 'bot@p.iam.gserviceaccount.com');
  assert.ok(sa?.private_key.includes('\nAAA\n'));
  assert.equal(parseServiceAccount(Buffer.from(json).toString('base64'))?.client_email, 'bot@p.iam.gserviceaccount.com');
  assert.equal(parseServiceAccount('{"client_email":"x"}'), null);
  assert.equal(parseServiceAccount(''), null);
  assert.equal(parseServiceAccount('not json'), null);
});

test('JWT подписан RS256 и проверяется публичным ключом', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const jwt = signJwt({ client_email: 'a@b.c', private_key: pem }, 1_700_000_000);
  const [h, c, sig] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(c as string, 'base64url').toString());
  assert.equal(claims.iss, 'a@b.c');
  assert.equal(claims.exp - claims.iat, 3600);
  assert.ok(claims.scope.includes('spreadsheets'));
  const v = createVerify('RSA-SHA256');
  v.update(`${h}.${c}`);
  assert.ok(v.verify(publicKey, Buffer.from(sig as string, 'base64url')));
});

test('листы: название без запрещённых символов, A1 с кавычками', () => {
  assert.equal(sheetTitle('Cup [1/2]: финал?'), 'Cup 1 2 финал');
  assert.equal(sheetTitle('  '), 'Турнир');
  assert.equal(a1("Team's cup"), "'Team''s cup'!A1");
});

test('лист турнира: стадии с суммами, итог, чеки со ссылками, формулы экранированы', () => {
  const rows = buildPaymentSheet(
    {
      title: '=CUP',
      stages: [
        { id: 'q', name: 'QUALIFICATIONS' },
        { id: 's', name: 'SEMI' },
      ],
      payments: [
        { stage_id: 'q', team_name: 'HyperPower', amount: 500, currency: 'RUB', payer: '@cap', note: null, paid_at: '2026-12-01T15:00:00Z', receipt_token: 'a'.repeat(32), receipt_path: 't/x.jpg', group_name: 'A' },
        { stage_id: 'q', team_name: 'Vortex', amount: 500, currency: 'RUB', payer: null, note: 'наличные', paid_at: '2026-12-01T16:00:00Z', receipt_token: 'b'.repeat(32), receipt_path: null, group_name: null },
        { stage_id: 'q', team_name: 'KZ', amount: 2000, currency: 'KZT', payer: null, note: null, paid_at: '2026-12-01T17:00:00Z', receipt_token: 'c'.repeat(32), receipt_path: null, group_name: null },
      ],
    },
    'https://nevermore.skin',
    new Date('2026-12-01T18:00:00Z'),
  );
  assert.deepEqual(rows[0], ["'=CUP"]);
  assert.deepEqual(rows[1], ['Обновлено 01.12.2026 21:00 МСК']);
  assert.deepEqual(rows[3], ['Стадия', 'Оплачено слотов', 'Заработано']);
  assert.deepEqual(rows[4], ['QUALIFICATIONS', 3, '1 000 ₽ + 2 000 ₸']);
  assert.deepEqual(rows[5], ['SEMI', 0, '0']);
  assert.deepEqual(rows[6], ['ИТОГО', 3, '1 000 ₽ + 2 000 ₸']);
  assert.deepEqual(rows[9], ['Дата (МСК)', 'Стадия', 'Группа', 'Команда', 'Кто платил', 'Сумма', 'Валюта', 'Чек', 'Комментарий']);
  assert.deepEqual(rows[10], ['01.12.2026 18:00', 'QUALIFICATIONS', 'A', 'HyperPower', "'@cap", 500, 'RUB', `https://nevermore.skin/receipt/${'a'.repeat(32)}`, '']);
  assert.equal(rows[11]?.[7], '');
  assert.equal(rows.length, 13);
});

test('итог по валютам', () => {
  assert.equal(
    totalByCurrency([
      { slot: 1, team: 'a', amount: 1000, currency: 'RUB', payer: null, note: null },
      { slot: 2, team: 'b', amount: 500.5, currency: 'RUB', payer: null, note: null },
      { slot: null, team: 'c', amount: 20, currency: 'USD', payer: null, note: null },
    ]),
    '1 500,50 ₽ + 20 $',
  );
});
