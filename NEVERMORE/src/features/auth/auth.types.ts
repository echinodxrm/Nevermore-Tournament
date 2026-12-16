import type { AppRole } from '@/features/roles/permissions.policy';

export type SessionUser = {
  id: string;
  username: string;
  displayName: string | null;
  role: AppRole;
  isActive: boolean;
  subscriptionExpiresAt: string | null;
  sessionId: string;
  /** Способ входа: пароль в браузере или Telegram Mini App (SEC-22). */
  authMethod: 'password' | 'tma';
};

export type AppUserRow = {
  id: string;
  username: string;
  password_hash: string;
  role: AppRole;
  display_name: string | null;
  is_active: boolean;
  subscription_expires_at: string | null;
  session_version: number;
};

export type ActiveSessionInfo = {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
};
