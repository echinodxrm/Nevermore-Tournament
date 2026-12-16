'use server';

import { assertSameOrigin, getRequestMeta } from '@/lib/request-context.server';
import { parseForm, revalidateEverything, runAction } from '@/lib/action-runner.server';
import type { ActionResult } from '@/lib/action-result.types';
import { requirePermission } from '@/features/auth/auth.guards';
import {
  badgeSchema,
  codesSchema,
  daySchema,
  fillSchema,
  idSchema,
  parseCodes,
  parseRequiredChats,
  poolSchema,
  seasonSchema,
} from '@/features/advent/advent-admin.schemas';
import {
  addCodes,
  commitSeed,
  createBadge,
  createPool,
  deleteBadge,
  deletePool,
  fillDays,
  notifyWinners,
  performDraw,
  saveDay,
  saveSeason,
} from '@/features/advent/advent-admin.service';

const manager = () => requirePermission('advent.manage');

export async function saveSeasonAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.save_season', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(seasonSchema, form, ['year', 'title', 'startsOn', 'daysCount', 'catchUpDays', 'fatWindowDays', 'drawWinnersCount', 'isEnabled', 'requiredChats']);
    if (!p.ok) return p.result;
    const chats = parseRequiredChats(p.data.requiredChats);
    if (!chats.ok) return { ok: false, error: chats.error, fieldErrors: { requiredChats: chats.error } };
    const { requiredChats: _raw, ...rest } = p.data;
    await saveSeason(user, { ...rest, requiredChats: chats.chats }, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: p.data.isEnabled ? 'Сезон сохранён и включён' : 'Сезон сохранён (выключен)' };
  });
}

export async function saveDayAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.save_day', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(daySchema, form, ['seasonId', 'dayNumber', 'title', 'description', 'points', 'tickets', 'badgeId', 'promoPoolId', 'isFat']);
    if (!p.ok) return p.result;
    const { seasonId, ...day } = p.data;
    await saveDay(user, seasonId, day, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `День ${day.dayNumber} сохранён` };
  });
}

export async function fillDaysAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.fill', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(fillSchema, form, ['seasonId', 'points', 'tickets']);
    if (!p.ok) return p.result;
    const n = await fillDays(user, p.data.seasonId, p.data.points, p.data.tickets, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Все ${n} дней: ${p.data.points} очков и ${p.data.tickets} билетов` };
  });
}

export async function createBadgeAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.badge_create', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(badgeSchema, form, ['code', 'title', 'emoji']);
    if (!p.ok) return p.result;
    await createBadge(user, p.data, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Значок «${p.data.title}» создан` };
  });
}

export async function deleteBadgeAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.badge_delete', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    await deleteBadge(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Значок удалён' };
  });
}

export async function createPoolAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.pool_create', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(poolSchema, form, ['seasonId', 'title']);
    if (!p.ok) return p.result;
    await createPool(user, p.data.seasonId, p.data.title, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Пул «${p.data.title}» создан` };
  });
}

export async function addCodesAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.codes_add', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(codesSchema, form, ['poolId', 'codes']);
    if (!p.ok) return p.result;
    const codes = parseCodes(p.data.codes);
    if (!codes.ok) return { ok: false, error: codes.error, fieldErrors: { codes: codes.error } };
    const n = await addCodes(user, p.data.poolId, codes.codes, getRequestMeta());
    revalidateEverything();
    const skipped = codes.codes.length - n;
    return { ok: true, message: `Добавлено кодов: ${n}${skipped > 0 ? `, повторов пропущено: ${skipped}` : ''}` };
  });
}

export async function deletePoolAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.pool_delete', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    await deletePool(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: 'Пул удалён' };
  });
}

export async function commitSeedAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.commit_seed', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    const hash = await commitSeed(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Seed зафиксирован. Публичный хэш: ${hash.slice(0, 16)}…` };
  });
}

export async function performDrawAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.draw', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    const n = await performDraw(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: n === 0 ? 'Розыгрыш проведён, но участников с билетами нет' : `Розыгрыш проведён: победителей ${n}` };
  });
}

export async function notifyWinnersAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return runAction('advent.notify_winners', async () => {
    assertSameOrigin();
    const user = await manager();
    const p = parseForm(idSchema, form, ['id']);
    if (!p.ok) return p.result;
    const n = await notifyWinners(user, p.data.id, getRequestMeta());
    revalidateEverything();
    return { ok: true, message: `Поздравления поставлены в очередь бота: ${n}` };
  });
}
