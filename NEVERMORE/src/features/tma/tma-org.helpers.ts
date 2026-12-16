import { z } from 'zod';
import type { PanelTournament } from '@/features/tournaments/tournaments.types';
import type { PanelStage } from '@/features/stages/stages.types';
import type { GroupBoard } from '@/features/slots/slots.service';

/** Компактные ответы для Mini App организатора: только то, что рисует экран телефона. */

export type OrgTournament = {
  id: string;
  title: string;
  status: PanelTournament['status'];
  published: boolean;
  cover: string | null;
  startsAt: string | null;
  groups: number;
  teams: number;
};

export type OrgGroupSummary = {
  id: string;
  name: string;
  capacity: number;
  filled: number;
  confirmed: number;
  status: string;
  startsAt: string | null;
  mapName: string | null;
};

export type OrgStage = {
  id: string;
  name: string;
  status: PanelStage['status'];
  isFinal: boolean;
  cover: string | null;
  totals: { groups: number; filled: number; capacity: number };
  unscheduled: number;
  groups: OrgGroupSummary[];
};

export type OrgSlot = {
  id: string;
  number: number;
  team: { name: string; tag: string; logo: string | null; captain: string | null } | null;
  confirmed: boolean;
  vip: boolean;
  paid: boolean;
  over: boolean;
  progress: 'advanced' | 'out' | null;
};

export type OrgGroup = {
  tournament: { id: string; title: string };
  stage: { id: string; name: string };
  group: { id: string; name: string; capacity: number; status: string; startsAt: string | null; mapName: string | null; autoSlotFrom: number };
  cover: string | null;
  filled: number;
  confirmed: number;
  canEdit: boolean;
  slots: OrgSlot[];
};

export const ORG_SLOT_ACTIONS = ['confirm', 'unconfirm', 'vip', 'unvip', 'release'] as const;
export type OrgSlotAction = (typeof ORG_SLOT_ACTIONS)[number];

export const orgSlotActionSchema = z.object({
  tournamentId: z.string().uuid('Неверный турнир'),
  groupId: z.string().uuid('Неверная группа'),
  slotId: z.string().uuid('Неверный слот'),
  action: z.enum(ORG_SLOT_ACTIONS, { errorMap: () => ({ message: 'Неизвестное действие' }) }),
});

export function toOrgTournament(t: PanelTournament): OrgTournament {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    published: t.publishStatus === 'published',
    cover: t.bannerUrl,
    startsAt: t.startsAt,
    groups: t.groupsCount ?? 0,
    teams: t.teamsCount ?? 0,
  };
}

export function toOrgStage(s: PanelStage): OrgStage {
  return {
    id: s.id,
    name: s.name,
    status: s.status,
    isFinal: s.isFinal,
    cover: s.coverUrl,
    totals: s.totals,
    unscheduled: s.groups.filter((g) => !g.startsAt).length,
    groups: s.groups.map((g) => ({
      id: g.id,
      name: g.name,
      capacity: g.capacity,
      filled: g.filled,
      confirmed: g.confirmed,
      status: g.status,
      startsAt: g.startsAt,
      mapName: g.mapName,
    })),
  };
}

export function toOrgGroup(b: GroupBoard): OrgGroup {
  return {
    tournament: { id: b.tournament.id, title: b.tournament.title },
    stage: { id: b.stage.id, name: b.stage.name },
    group: {
      id: b.group.id,
      name: b.group.name,
      capacity: b.group.capacity,
      status: b.group.status,
      startsAt: b.group.startsAt,
      mapName: b.group.mapName,
      autoSlotFrom: b.group.autoSlotFrom,
    },
    cover: b.cover,
    filled: b.filled,
    confirmed: b.confirmed,
    canEdit: b.can.editSlots,
    slots: b.slots.map((s) => {
      // Контакты капитана — только если панель их показывает этому пользователю
      const cap = s.team?.captains?.find((c) => c.isPrimary) ?? s.team?.captains?.[0] ?? null;
      return {
        id: s.id,
        number: s.slotNumber,
        team: s.team ? { name: s.team.name, tag: s.team.tag, logo: s.team.logoUrl, captain: cap?.username ? `@${cap.username}` : null } : null,
        confirmed: Boolean(s.confirmedAt),
        vip: s.isVip,
        paid: s.paid,
        over: s.overCapacity,
        progress: s.progress?.kind ?? null,
      };
    }),
  };
}

export type OrgProofs = {
  title: string;
  attempts: Array<{ id: string; team: string; status: 'accepted' | 'rejected' | 'pending'; valid: number; total: number; min: number; at: string; recheck: boolean }>;
  problems: Array<{ id: string; team: string; members: number; at: string }>;
  okCount: number;
};

export const orgProofDecisionSchema = z.object({
  tournamentId: z.string().uuid('Неверный турнир'),
  rosterId: z.string().uuid('Неверный состав'),
  decision: z.enum(['accept', 'release'], { errorMap: () => ({ message: 'Неизвестное решение' }) }),
});

export function toOrgProofs(b: {
  tournament: { title: string };
  rosters: Array<{ id: string; teamName: string; status: 'ok' | 'problem'; updatedAt: string; members: unknown[] }>;
  attempts: Array<{ id: string; kind: 'submit' | 'recheck'; teamName: string; status: 'accepted' | 'rejected' | 'pending'; valid: number; total: number; min: number; createdAt: string }>;
}): OrgProofs {
  return {
    title: b.tournament.title,
    attempts: b.attempts.slice(0, 40).map((a) => ({ id: a.id, team: a.teamName, status: a.status, valid: a.valid, total: a.total, min: a.min, at: a.createdAt, recheck: a.kind === 'recheck' })),
    problems: b.rosters.filter((r) => r.status === 'problem').map((r) => ({ id: r.id, team: r.teamName, members: r.members.length, at: r.updatedAt })),
    okCount: b.rosters.filter((r) => r.status === 'ok').length,
  };
}

/** Быстрое создание турнира с телефона: название, фонд, первый день и готовый формат. */
export const orgQuickCreateSchema = z.object({
  title: z.string().trim().min(2, 'Название — минимум 2 символа').max(120, 'До 120 символов'),
  prizeText: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : null)),
  firstDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Укажите дату первого дня'),
  presetId: z.string().min(1).max(40),
  organizerUrl: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^https:\/\/t\.me\/[A-Za-z0-9_+/-]{2,120}$/.test(v), 'Ссылка вида https://t.me/…'),
  requireProof: z.boolean().default(false),
});
export type OrgQuickCreate = z.output<typeof orgQuickCreateSchema>;
