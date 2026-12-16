import { z } from 'zod';
import { uuidField } from '@/lib/form-fields.schemas';

const cell = z.union([z.string().max(6), z.number().int().min(-9999).max(9999), z.null()]);

/** Тело сохранения игры от клиента (SEC-8): размер и форма ограничены до обращения к БД. */
export const saveResultsSchema = z.object({
  tournamentId: uuidField,
  groupId: uuidField,
  matchId: uuidField,
  expectedRevision: z.number().int().min(0).max(100000),
  note: z
    .string()
    .trim()
    .max(500, 'Заметка до 500 символов')
    .nullable()
    .transform((v) => (v ? v : null)),
  rows: z
    .array(z.object({ teamId: uuidField, place: cell, kills: cell, absent: z.boolean() }))
    .min(1)
    .max(200),
  /** Строки пришли из импорта: после сохранения импорт помечается подтверждённым */
  importId: uuidField.nullable().optional(),
});

export const rollbackSchema = z.object({
  tournamentId: uuidField,
  groupId: uuidField,
  matchId: uuidField,
  revision: z.coerce.number().int().min(1),
  expectedRevision: z.coerce.number().int().min(0),
});

export const publishGameSchema = z.object({
  tournamentId: uuidField,
  groupId: uuidField,
  matchId: uuidField,
  publish: z.enum(['true', 'false']).transform((v) => v === 'true'),
  revision: z.coerce.number().int().min(0),
});

export const manualOrderSchema = z.object({
  tournamentId: uuidField,
  groupId: uuidField,
  order: z.array(uuidField).max(200),
});
