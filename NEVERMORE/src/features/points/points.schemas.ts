import { z } from 'zod';
import { intField, uuidField } from '@/lib/form-fields.schemas';
import { normalizeTiebreakOrder, parsePlacementPoints, TIEBREAK_CRITERIA } from '@/features/results/points.config';

const placementPointsField = z.string().transform((v, ctx) => {
  const parsed = parsePlacementPoints(v);
  if (!parsed.ok) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.error });
    return z.NEVER;
  }
  return parsed.value;
});

const killPointsField = z.coerce
  .number({ invalid_type_error: 'Очки за килл: нужно число' })
  .min(0, 'Не меньше 0')
  .max(100, 'Не больше 100')
  .refine((v) => Math.round(v * 100) === v * 100, 'Не больше двух знаков после запятой');

export const templateFieldsSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название').max(60, 'До 60 символов'),
  placementPoints: placementPointsField,
  killPoints: killPointsField,
});

export const templateUpdateSchema = templateFieldsSchema.extend({ templateId: uuidField });
export const templateRefSchema = z.object({ templateId: uuidField });

/**
 * Порядок тай-брейков приходит полями tb1..tb6 (выпадающие списки). Пустые пропускаются,
 * TOTAL обязан быть первым — так же проверяет CHECK в БД.
 */
export const tournamentPointsSchema = z
  .object({
    tournamentId: uuidField,
    placementPoints: placementPointsField,
    killPoints: killPointsField,
    maxTeamKills: intField(1, 99, 'Максимум киллов'),
    tb1: z.string().optional(),
    tb2: z.string().optional(),
    tb3: z.string().optional(),
    tb4: z.string().optional(),
    tb5: z.string().optional(),
    tb6: z.string().optional(),
  })
  .transform((v, ctx) => {
    const raw = [v.tb1, v.tb2, v.tb3, v.tb4, v.tb5, v.tb6].filter((x): x is string => !!x && (TIEBREAK_CRITERIA as readonly string[]).includes(x));
    const order = normalizeTiebreakOrder(raw);
    if (!order) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tb1'], message: 'Первым критерием должен быть TOTAL' });
      return z.NEVER;
    }
    return { tournamentId: v.tournamentId, placementPoints: v.placementPoints, killPoints: v.killPoints, maxTeamKills: v.maxTeamKills, tiebreakOrder: order };
  });

export const applyTemplateSchema = z.object({ tournamentId: uuidField, templateId: uuidField });
