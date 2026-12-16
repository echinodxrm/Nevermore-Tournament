import { z } from 'zod';
import { mskDateTime, optionalText } from '@/lib/form-fields.schemas';

export const tournamentFieldsSchema = z
  .object({
    title: z.string().trim().min(2, 'Минимум 2 символа').max(120, 'До 120 символов'),
    description: z.string().trim().max(4000, 'До 4000 символов').default(''),
    startsAt: mskDateTime,
    endsAt: mskDateTime,
    prizeText: optionalText(200),
    formatText: optionalText(200),
  })
  .refine((v) => !v.startsAt || !v.endsAt || v.endsAt >= v.startsAt, { path: ['endsAt'], message: 'Окончание раньше начала' });

export const tournamentUpdateSchema = z
  .object({ id: z.string().uuid(), status: z.enum(['upcoming', 'live', 'finished']) })
  .and(tournamentFieldsSchema);

export const tournamentIdSchema = z.object({ id: z.string().uuid() });

export const publishSchema = z.object({
  id: z.string().uuid(),
  publish: z.enum(['true', 'false']).transform((v) => v === 'true'),
});
