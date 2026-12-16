import { z } from 'zod';

/**
 * «Перенос турнира»: организатор приносит анонс (текст, файл плана или разбор через ИИ),
 * мы создаём турнир черновиком со стадиями, группами и временем игр. «Отпечаток» (externalKey)
 * не даёт создать один и тот же турнир дважды — повторный перенос открывает уже созданный.
 */

const tgUrl = z
  .string()
  .trim()
  .regex(/^https:\/\/t\.me\/[A-Za-z0-9_+/-]{2,120}$/, 'Ссылка вида https://t.me/…');

const isoUtc = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z$/.test(v) && !Number.isNaN(Date.parse(v)), 'Время в формате 2026-12-07T15:00:00Z');

export const transferStageSchema = z.object({
  name: z.string().trim().min(1, 'Название стадии').max(40, 'Название стадии — до 40 символов'),
  advancePerGroup: z.number().int().min(1).max(100).nullable(),
  gamesCount: z.number().int().min(1).max(12).default(4),
  maps: z.array(z.string().trim().min(1).max(30)).max(12).default([]),
  groups: z
    .array(z.object({ name: z.string().trim().min(1).max(20), startsAt: isoUtc.nullable() }))
    .max(60, 'Не больше 60 групп в стадии'),
});

export const transferPlanSchema = z.object({
  title: z.string().trim().min(2, 'Название турнира').max(120),
  prizeText: z.string().trim().max(200).nullable().default(null),
  organizerUrl: tgUrl.nullable().default(null),
  captainChatUrl: tgUrl.nullable().default(null),
  description: z.string().trim().max(4000).default(''),
  externalKey: z
    .string()
    .regex(/^[a-z0-9:_.-]{6,200}$/)
    .nullable()
    .default(null),
  capacity: z.number().int().min(2).max(100).default(18),
  requireProof: z.boolean().default(false),
  stages: z.array(transferStageSchema).min(1, 'Нужна хотя бы одна стадия').max(8, 'Не больше 8 стадий'),
});
export type TransferPlan = z.output<typeof transferPlanSchema>;

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya',
};

export function keySlug(s: string): string {
  return s
    .toLowerCase()
    .split('')
    .map((c) => TRANSLIT[c] ?? c)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * Отпечаток турнира: канал организатора + название + дата первой игры.
 * Одинаковый анонс, пересланный дважды (или разными людьми), даёт один и тот же ключ.
 */
export function externalKeyFor(plan: Pick<TransferPlan, 'title' | 'organizerUrl' | 'stages'>): string {
  const handle = plan.organizerUrl ? plan.organizerUrl.replace(/\/+$/, '').split('/').pop()!.toLowerCase().replace(/[^a-z0-9_]/g, '') : 'nochannel';
  const first = plan.stages
    .flatMap((s) => s.groups.map((g) => g.startsAt))
    .filter((v): v is string => !!v)
    .sort()[0];
  const day = first ? first.slice(0, 10).replace(/-/g, '') : 'nodate';
  return `tg:${handle || 'nochannel'}:${keySlug(plan.title) || 'tournament'}:${day}`.slice(0, 200);
}

/** Карты стадии в формате пресета («Erangel, Miramar, Rondo»). */
export function mapPreset(maps: readonly string[]): string | null {
  const clean = maps.map((m) => m.trim()).filter(Boolean);
  return clean.length ? clean.join(', ').slice(0, 300) : null;
}

/** Интервал игр по умолчанию: 4 игры в группе ≈ 35 минут на игру. */
export const DEFAULT_GAME_INTERVAL = 35;

/** Сводка для предпросмотра: «4 стадии · 24 группы · 7 дек. — 18 дек.» */
export function planSummary(plan: TransferPlan): { stages: number; groups: number; first: string | null; last: string | null } {
  const starts = plan.stages.flatMap((s) => s.groups.map((g) => g.startsAt)).filter((v): v is string => !!v).sort();
  return { stages: plan.stages.length, groups: plan.stages.reduce((n, s) => n + s.groups.length, 0), first: starts[0] ?? null, last: starts[starts.length - 1] ?? null };
}
