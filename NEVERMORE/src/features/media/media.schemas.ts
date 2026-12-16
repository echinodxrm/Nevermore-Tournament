import { z } from 'zod';
import { optionalText, uuidField } from '@/lib/form-fields.schemas';

export const headerLabelSchema = z.object({ label: optionalText(60) });
export const headerRenameSchema = z.object({ assetId: uuidField, label: optionalText(60) });
export const headerRefSchema = z.object({ assetId: uuidField });
export const headerPickSchema = z.object({ tournamentId: uuidField, assetId: uuidField });
export const headerPurgeSchema = z.object({ olderThanDays: z.coerce.number().int().min(0, 'От 0 дней').max(3650) });
