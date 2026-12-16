import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, matchTitle, normalizeAmount, parsePaymentLine, parsePaymentMessage } from '../../src/features/payments/payments.parser.ts';

test('строка оплаты: слот, команда, сумма, плательщик, валюта, комментарий', () => {
  assert.deepEqual(parsePaymentLine('HyperPower 500 @iamx_o'), { slot: null, team: 'HyperPower', amount: 500, currency: 'RUB', payer: 'iamx_o', note: null });
  assert.deepEqual(parsePaymentLine('4 Vortex Crush — 1 000 ₽ — @zkzmk11'), { slot: 4, team: 'Vortex Crush', amount: 1000, currency: 'RUB', payer: 'zkzmk11', note: null });
  assert.deepEqual(parsePaymentLine('KZ ALPHA | 2к тг | @kz_cap # без чека'), { slot: null, team: 'KZ ALPHA', amount: 2000, currency: 'KZT', payer: 'kz_cap', note: 'без чека' });
  assert.deepEqual(parsePaymentLine('слот 3 TEAM 911 1500'.replace('слот 3', '3 слот')), { slot: 3, team: 'TEAM 911', amount: 1500, currency: 'RUB', payer: null, note: null });
  assert.deepEqual(parsePaymentLine('4RMA academy $5'), { slot: null, team: '4RMA academy', amount: 5, currency: 'USD', payer: null, note: null });
  assert.deepEqual(parsePaymentLine('01 TEAM 2 500,50 руб'), { slot: null, team: '01 TEAM', amount: 2500.5, currency: 'RUB', payer: null, note: null });
  assert.equal(parsePaymentLine('DIAMONDS TOURNAMENT'), null);
  assert.equal(parsePaymentLine('1 5000'), 'no_team');
});

test('сообщение: две строки-заголовка (турнир, стадия), ошибки по строкам', () => {
  const r = parsePaymentMessage('DIAMONDS TOURNAMENT\nQUARTERFINALS\nHyperPower 500 @iamx_o\nVortex 500\nспасибо всем');
  assert.deepEqual(r.headers, ['DIAMONDS TOURNAMENT', 'QUARTERFINALS']);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.errors, ['спасибо всем']);
  const plain = parsePaymentMessage('HyperPower 500\nVortex 300', 'KZT');
  assert.deepEqual(plain.headers, []);
  assert.equal(plain.items[1]?.currency, 'KZT');
});

test('суммы: тысячи через пробел/точку, копейки, «к»', () => {
  assert.equal(normalizeAmount('1 500', undefined, false), 1500);
  assert.equal(normalizeAmount('1.500', undefined, false), 1500);
  assert.equal(normalizeAmount('15', '5', false), 15.5);
  assert.equal(normalizeAmount('2', '5', true), 2500);
});

test('турнир и стадия по названию, формат суммы', () => {
  const list = [{ id: 'a', title: 'DIAMONDS TOURNAMENT' }, { id: 'b', title: 'Diamonds Event' }, { id: 'c', title: 'GODS ASSEMBLY' }];
  assert.equal(matchTitle('diamonds tournament', list), 'a');
  assert.equal(matchTitle('Gods', list), 'c');
  assert.equal(matchTitle('Diamonds', list), null);
  assert.equal(matchTitle('semi final', [{ id: 's', title: 'SEMI-FINAL' }, { id: 'f', title: 'FINAL' }]), 's');
  assert.equal(formatMoney(5000, 'RUB'), '5 000 ₽');
  assert.equal(formatMoney(12.5, 'USDT'), '12,50 USDT');
});
