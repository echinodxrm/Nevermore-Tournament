import { PanelSidebar } from '@/components/layout/PanelSidebar';
import { PanelTopHeader } from '@/components/layout/PanelTopHeader';
import { PanelBottomNav } from '@/components/layout/PanelBottomNav';
import { SubscriptionBanner } from '@/components/panel/SubscriptionBanner';
import { requirePagePermission, toActor } from '@/features/auth/auth.guards';
import { can, ROLE_LABELS } from '@/features/roles/permissions.policy';
import { getSubscriptionState } from '@/features/billing/subscription.policy';
import { siteConfig, type NavItem } from '@/config/nevermore.site-config';

export const dynamic = 'force-dynamic';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePagePermission('panel.enter', '/panel');
  const actor = toActor(user);
  const accountMenu: NavItem[] = siteConfig.panelAccountMenu.filter((item: NavItem) => !item.requires || can(actor, item.requires));
  const subscription = getSubscriptionState({ role: user.role, isActive: user.isActive, subscriptionExpiresAt: user.subscriptionExpiresAt });
  return (
    <div className="min-h-screen md:flex">
      <PanelSidebar accountMenu={accountMenu} userLabel={user.displayName ?? user.username} roleLabel={ROLE_LABELS[user.role]} />
      <div className="min-w-0 flex-1">
        <PanelTopHeader />
        <main id="main" className="nm-pb-safe mx-auto max-w-5xl space-y-6 px-4 pt-6 md:p-8">
          <SubscriptionBanner state={subscription} />
          {children}
        </main>
      </div>
      <PanelBottomNav />
    </div>
  );
}
