import { z } from 'zod';
import { checkboxField, intField, mskDateTime, optionalIntField, optionalText, uuidField } from '@/lib/form-fields.schemas';
import { dateField, scheduleChoiceField } from '@/features/stages/schedule-templates.schemas';

const stageStatus = z.enum(['registration', 'confirmation', 'running', 'finished'], { errorMap: () => ({ message: 'Выберите статус' }) });
const groupStatus = z.enum(['draft', 'collecting', 'confirming', 'ready', 'running', 'finished'], { errorMap: () => ({ message: 'Выберите статус' }) });
const matchStatus = z.enum(['scheduled', 'live', 'finished', 'postponed'], { errorMap: () => ({ message: 'Выберите статус' }) });

const stageName = z.string().trim().min(1, 'Укажите название').max(40, 'До 40 символов');
const groupName = z.string().trim().min(1, 'Укажите название').max(40, 'До 40 символов');

export const stageFieldsSchema = z.object({
  tournamentId: uuidField,
  name: stageName,
  status: stageStatus.default('registration'),
  isFinal: checkboxField,
  mapPreset: optionalText(200),
  gamesCount: intField(1, 30, 'Игр в группе'),
  gameIntervalMinutes: intField(5, 240, 'Интервал между играми'),
  gameMinutes: optionalIntField(5, 240, 'Длительность игры'),
  /** Шаблон времени: задаёт число игр, длительность и интервал вместо полей выше. */
  scheduleChoice: scheduleChoiceField,
});

export const stageUpdateSchema = stageFieldsSchema.extend({ stageId: uuidField });

export const stageRefSchema = z.object({ tournamentId: uuidField, stageId: uuidField });
export const stageMoveSchema = stageRefSchema.extend({ direction: z.enum(['up', 'down']) });

export const groupFieldsSchema = z.object({
  tournamentId: uuidField,
  name: groupName,
  capacity: intField(1, 100, 'Вместимость'),
  startsAt: mskDateTime,
  mapName: optionalText(40),
  confirmDeadline: mskDateTime,
});

export const groupCreateSchema = groupFieldsSchema.extend({ stageId: uuidField, scheduleChoice: scheduleChoiceField, startDate: dateField });
export const groupUpdateSchema = groupFieldsSchema.extend({ groupId: uuidField, status: groupStatus });
export const groupRefSchema = z.object({ tournamentId: uuidField, groupId: uuidField });
export const groupStatusSchema = groupRefSchema.extend({ status: groupStatus });

/** Пакетное создание групп: «Группа A…I» или «S1…S9», старт первой и шаг между группами. */
export const groupBulkSchema = z.object({
  tournamentId: uuidField,
  stageId: uuidField,
  count: intField(1, 50, 'Количество'),
  naming: z.enum(['letters', 'numbers']),
  prefix: z.string().trim().max(20, 'До 20 символов').default(''),
  capacity: intField(1, 100, 'Вместимость'),
  firstStartsAt: mskDateTime,
  gapMinutes: intField(0, 720, 'Шаг между группами'),
  scheduleChoice: scheduleChoiceField,
  firstDate: dateField,
  perSlot: intField(1, 10, 'Групп в одно время').default(1),
});

export const matchUpdateSchema = z.object({
  tournamentId: uuidField,
  groupId: uuidField,
  matchId: uuidField,
  startsAt: mskDateTime,
  mapName: optionalText(40),
  status: matchStatus,
});
