import { z } from 'zod';
import { uuidField } from '@/lib/form-fields.schemas';
import { ASSISTANT_GRANTABLE, type AssistantPermission } from '@/features/roles/permissions.policy';

/** Права помощника приходят чекбоксами perm_<право>; неизвестные отбрасываются. */
export function readPermissions(form: FormData): AssistantPermission[] {
  return ASSISTANT_GRANTABLE.filter((p) => form.get(`perm_${p}`) === 'on');
}

export const staffAddSchema = z.object({
  tournamentId: uuidField,
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,32}$/, 'Логин аккаунта: 3–32 символа'),
  role: z.enum(['judge', 'manager', 'assistant'], { errorMap: () => ({ message: 'Выберите роль' }) }),
});

export const staffUpdateSchema = z.object({
  tournamentId: uuidField,
  staffId: uuidField,
  role: z.enum(['judge', 'manager', 'assistant']),
});

export const staffRemoveSchema = z.object({ tournamentId: uuidField, staffId: uuidField });
