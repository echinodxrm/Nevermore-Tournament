import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agoRu, lfgCreateSchema, lfgReportSchema } from '../../src/features/community/lfg.schemas.ts';

test('комьюнити: объявление игрока и команды', () => {
  const p = lfgCreateSchema.parse({ kind: 'player', title: '  Ищу команду на финалы ', roles: ['fragger', 'igl'], teamName: 'X', playersNeeded: 2 });
  assert.equal(p.title, 'Ищу команду на финалы');
  assert.equal(p.teamName, null);
  assert.equal(p.playersNeeded, null);
  assert.equal(p.language, 'ru');
  assert.equal(lfgCreateSchema.safeParse({ kind: 'team', title: 'Ищем снайпера' }).success, false);
  assert.equal(lfgCreateSchema.parse({ kind: 'team', title: 'Ищем снайпера', playersNeeded: 1, teamName: 'Ravens' }).teamName, 'Ravens');
  assert.equal(lfgCreateSchema.safeParse({ kind: 'player', title: 'abc' }).success, false);
  assert.equal(lfgCreateSchema.safeParse({ kind: 'player', title: 'Ищу команду', roles: ['god'] }).success, false);
  assert.equal(lfgReportSchema.safeParse({ postId: '00000000-0000-4000-8000-000000000001', reason: 'spam' }).success, true);
});

test('комьюнити: «сколько назад»', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  assert.equal(agoRu('2026-11-29T11:59:40Z', now), 'только что');
  assert.equal(agoRu('2026-11-29T11:15:00Z', now), '45 мин назад');
  assert.equal(agoRu('2026-11-29T07:00:00Z', now), '5 ч назад');
  assert.equal(agoRu('2026-11-26T12:00:00Z', now), '3 дн назад');
});
