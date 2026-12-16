import { z } from 'zod';
import { uuidField } from '@/lib/form-fields.schemas';
import { MAX_STRUCTURE_STAGES } from '@/features/stages/structure-presets';

const int = (min: number, max: number, label: string) =>
  z.number({ invalid_type_error: `${label}: нужно число` }).int(`${label}: целое число`).min(min, `${label}: не меньше ${min}`).max(max, `${label}: не больше ${max}`);

const row = z.object({
  name: z.string().trim().min(1, 'Укажите название стадии').max(40, 'Название стадии — до 40 символов'),
  groups: int(1, 50, 'Групп'),
  capacity: int(1, 100, 'Мест в группе'),
  advancePerGroup: int(1, 100, 'Проходят из группы').nullable(),
  schedule: z.string().regex(/^(tpl:[a-z0-9-]{3,40}|pair:[a-z]{2,20})$/, 'Выберите расписание'),
  perSlot: int(1, 10, 'Групп в одно время'),
});

/** План «Мастера структуры» приходит из формы одним JSON-полем и целиком проверяется здесь. */
export const structurePlanSchema = z
  .object({
    tournamentId: uuidField,
    firstDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Укажите первый день'),
    reserveCount: int(0, 50, 'Резерв'),
    requireProof: z.boolean(),
    stages: z.array(row).min(1, 'Нужна хотя бы одна стадия').max(MAX_STRUCTURE_STAGES, `Не больше ${MAX_STRUCTURE_STAGES} стадий`),
  })
  .superRefine((v, ctx) => {
    v.stages.forEach((s, i) => {
      const last = i === v.stages.length - 1;
      if (!last && s.advancePerGroup === null) ctx.addIssue({ code: 'custom', message: `${s.name}: укажите, сколько проходит из группы`, path: ['stages', i, 'advancePerGroup'] });
    });
    const total = v.stages.reduce((n, s) => n + s.groups, 0);
    if (total > 200) ctx.addIssue({ code: 'custom', message: 'Не больше 200 групп за раз', path: ['stages'] });
  });

export type StructurePlan = z.output<typeof structurePlanSchema>;
