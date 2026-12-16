import type { BotEnv } from '../config/env.schema.ts';
import type { BotData } from '../data/bot-data.service.ts';
import type { TelegramApi } from '../telegram/telegram-api.client.ts';
import type { ChatAdminCheck } from '../security/chat-admin.service.ts';
import type { FloodGuard } from '../security/flood-guard.policy.ts';
import type { ChatMembership } from '../security/chat-membership.service.ts';
import type { MessageLog } from '../chat/message-log.service.ts';
import type { ChatTracker } from '../chat/chat-tracker.service.ts';
import type { ProofAntispam } from '../proof/proof-antispam.policy.ts';

export type BotContext = {
  env: BotEnv;
  api: TelegramApi;
  data: BotData;
  admins: ChatAdminCheck;
  flood: FloodGuard;
  membership: ChatMembership;
  /** ID самого бота (getMe) — для проверки его прав в каналах /proof */
  botId: number;
  /** ID сообщений по темам за 48 ч — для /clear */
  messages: MessageLog;
  /** Кого и какие темы бот уже видел */
  tracker: ChatTracker;
  antispam: ProofAntispam;
};

/** Inline-клавиатура: кнопки-действия (callback_data) и кнопки-ссылки (только https). */
export type Keyboard = Array<Array<{ text: string; callback_data: string } | { text: string; url: string }>>;
