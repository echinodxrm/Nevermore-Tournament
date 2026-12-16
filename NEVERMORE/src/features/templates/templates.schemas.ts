import { z } from 'zod';
import { intField, optionalText, uuidField } from '@/lib/form-fields.schemas';
import { PRESET_IDS } from '@/features/templates/table-template.schema';

export const templateTitle = z.string().trim().min(1, 'Название обязательно').max(60, 'До 60 символов');
export const gridTemplateSchema = z.object({ title: templateTitle });
export const presetTemplateSchema = z.object({
  title: templateTitle,
  preset: z.enum(PRESET_IDS),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Цвет #RRGGBB'),
  rows: intField(8, 20, 'Строк'),
});
export const idSchema = z.object({ id: uuidField });
export const fontLabelSchema = z.object({ label: optionalText(80) });
export const saveLayoutSchema = z.object({ id: uuidField, title: templateTitle, layout: z.unknown() });
export const sendImageSchema = z.object({ tournamentId: uuidField, groupId: uuidField, templateId: uuidField, bindingId: uuidField });
