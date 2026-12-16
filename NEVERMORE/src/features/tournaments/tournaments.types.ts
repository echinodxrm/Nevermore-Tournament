export type TournamentStatus = 'upcoming' | 'live' | 'finished';
export type PublishStatus = 'draft' | 'published';

export type PanelTournament = {
  id: string;
  ownerId: string;
  ownerUsername: string | null;
  slug: string;
  title: string;
  description: string;
  publishStatus: PublishStatus;
  isVisible: boolean;
  status: TournamentStatus;
  startsAt: string | null;
  endsAt: string | null;
  prizeText: string | null;
  formatText: string | null;
  bannerUrl: string | null;
  bannerPath: string | null;
  organizerUrl: string | null;
  captainChatUrl: string | null;
  createdAt: string;
  stagesCount: number;
  /** Для карточек списка: групп и команд в слотах (заполняется в listPanelTournaments) */
  groupsCount?: number;
  teamsCount?: number;
};
