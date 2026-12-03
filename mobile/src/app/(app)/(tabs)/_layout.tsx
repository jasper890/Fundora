import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/components/tab-bar';
import { homeTab, useSession } from '@/hooks/use-session';

export default function TabsLayout() {
  const { user } = useSession();
  const isVerifier = !!user?.memberships.some((m) => m.role === 'VERIFIER');
  // A verifier-only or staff-only account has no awards of its own. "/" stays a route (removing it let
  // the navigator open an arbitrary tab): it is left out of the bar and redirects.
  const hidden = homeTab(user) ? 'index' : undefined;

  return (
    <Tabs screenOptions={{ headerShown: false, animation: 'fade' }} tabBar={(props) => <TabBar {...props} hidden={hidden} />}>
      <Tabs.Screen name="index" />
      <Tabs.Protected guard={isVerifier}>
        <Tabs.Screen name="reviews" />
      </Tabs.Protected>
      <Tabs.Protected guard={!!user?.is_staff}>
        <Tabs.Screen name="staff" />
      </Tabs.Protected>
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="wallet" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}
