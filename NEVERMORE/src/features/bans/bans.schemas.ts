import { z } from 'zod';
import { checkboxField, intField, uuidField } from '@/lib/form-fields.schemas';

/** Кого банить: @ник (ищем Telegram ID среди тех, кто писал боту), Telegram ID или PUBG ID. */
export const banCreateSchema = z
  .object({
    kind: z.enum(['username', 'telegram', 'pubg'], { errorMap: () => ({ message: 'Выберите, по чему банить' }) }),
    target: z.string().trim().min(1, 'Укажите игрока').max(40, 'Слишком длинно'),
    reason: z.string().trim().min(3, 'Причина — от 3 символов').max(300, 'Причина — до 300 символов'),
    days: intField(0, 3650, 'Срок'),
    platform: checkboxField,
  })
  .superRefine((v, ctx) => {
    const t = v.target.replace(/^@/, '');
    if (v.kind === 'username' && !/^[A-Za-z0-9_]{4,32}$/.test(t)) ctx.addIssue({ code: 'custom', path: ['target'], message: 'Ник Telegram: 4–32 латинских буквы, цифры, _' });
    if (v.kind === 'telegram' && !/^[1-9][0-9]{4,14}$/.test(t)) ctx.addIssue({ code: 'custom', path: ['target'], message: 'Telegram ID — только цифры' });
    if (v.kind === 'pubg' && !/^[0-9]{5,15}$/.test(t)) ctx.addIssue({ code: 'custom', path: ['target'], message: 'PUBG ID — 5–15 цифр' });
  });

export const banRefSchema = z.object({ banId: uuidField });
