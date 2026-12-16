import 'server-only';
import { AppError } from '@/lib/app-error.errors';
import { logger } from '@/lib/app-logger.logger';
import { askClaude, claudeAvailable, extractJsonObject } from '@/lib/claude.client.server';
import { externalKeyFor, transferPlanSchema, type TransferPlan } from '@/features/transfer/transfer.helpers';

/**
 * Разбор анонса турнира через Claude (Haiku, effort low): текст организатора → план
 * (стадии, группы, время по МСК → UTC). Команды и результаты не переносятся — только структура.
 */
const SYSTEM = `You convert a PUBG Mobile tournament announcement (usually Russian) into JSON. Output ONLY one JSON object, no prose.

Schema:
{"title": string, "prizeText": string|null, "organizerUrl": "https://t.me/..."|null, "captainChatUrl": "https://t.me/..."|null,
 "description": string, "capacity": integer (teams per group, default 18), "requireProof": boolean,
 "stages": [{"name": string, "advancePerGroup": integer|null, "gamesCount": integer, "maps": [string],
             "groups": [{"name": string, "startsAt": "YYYY-MM-DDTHH:MM:00Z"|null}]}]}

Rules:
- Times in the text are Moscow time (MSK, UTC+3). Convert to UTC: subtract 3 hours. "ночь 00:00" after a date means 00:00 of the NEXT day.
- Year: use CURRENT_YEAR given by the user; if the month is earlier than CURRENT_MONTH by more than 6 months, use the next year.
- "1–6 места проходят" means advancePerGroup = 6. The last stage (final) has advancePerGroup = null.
- gamesCount = number of maps listed for the group (default 4). Keep map names in English as written (Erangel, Miramar, Rondo, Sanhok, Livik, Vikendi).
- Group names: short, as written ("A", "A1", "B2"). If a stage has one unnamed group, name it "Final".
- Never invent teams, results, slot counts or prizes that are not in the text. Unknown values → null or [].
- description: 1–4 short lines in Russian with requirements from the text (subscriptions, proofs, rules). No marketing.
- prizeText: the prize pool exactly as written (e.g. "$180", "10 000 ₽").`;

export async function parseAnnouncement(text: string, now = new Date()): Promise<TransferPlan> {
  if (!claudeAvailable()) throw new AppError('validation', 'Разбор анонса через ИИ не настроен: добавьте ANTHROPIC_API_KEY в .env сайта');
  const clean = text.replace(/\u0000/g, '').slice(0, 12_000);
  if (clean.trim().length < 30) throw new AppError('validation', 'Вставьте текст анонса целиком: название, даты, стадии и группы');
  const msk = new Date(now.getTime() + 3 * 3_600_000);
  const header = `CURRENT_YEAR=${msk.getUTCFullYear()} CURRENT_MONTH=${msk.getUTCMonth() + 1}\n\nANNOUNCEMENT:\n`;
  let raw: string;
  try {
    raw = await askClaude({ system: SYSTEM, messages: [{ role: 'user', content: header + clean }], maxTokens: 6000, timeoutMs: 60_000 });
  } catch (error) {
    logger.warn('transfer.ai_failed', { reason: error instanceof Error ? error.message.slice(0, 60) : 'unknown' });
    throw new AppError('internal', 'ИИ сейчас не отвечает. Попробуйте ещё раз через минуту');
  }
  const parsed = transferPlanSchema.safeParse(extractJsonObject(raw));
  if (!parsed.success) {
    logger.warn('transfer.ai_bad_json', { issue: parsed.error.issues[0]?.message?.slice(0, 80) });
    throw new AppError('validation', 'Не удалось разобрать анонс. Проверьте, что в тексте есть стадии, группы и время');
  }
  return { ...parsed.data, externalKey: externalKeyFor(parsed.data) };
}
