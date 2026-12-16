export type TeamCaptain = { id: string; username: string | null; telegramUserId: number | null; isPrimary: boolean };

export type PanelTeamListItem = {
  id: string;
  slug: string;
  name: string;
  tag: string;
  logoUrl: string | null;
  aliases: string[];
  createdAt: string;
};

export type PanelTeamHistoryItem = {
  tournamentId: string;
  tournamentTitle: string;
  stageName: string;
  groupId: string;
  groupName: string;
  slotNumber: number;
};

export type PanelTeamCard = PanelTeamListItem & {
  note: string | null;
  logoPath: string | null;
  createdByUsername: string | null;
  canEdit: boolean;
  canDelete: boolean;
  /** null — у пользователя нет права видеть контакты (решение владельца, ARCHITECTURE Р3). */
  captains: TeamCaptain[] | null;
  history: PanelTeamHistoryItem[];
};

/** Команда в выдаче поиска для «Вписать»: занята ли уже в этой стадии. */
export type TeamPickItem = { id: string; name: string; tag: string; logoUrl: string | null; inStageGroup: string | null };

export type DuplicateHint = { id: string; name: string; tag: string; reason: 'same_name' | 'similar_name' | 'same_tag' | 'alias' };
