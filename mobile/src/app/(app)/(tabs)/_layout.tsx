import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/components/tab-bar';
import { useSession } from '@/hooks/use-session';

export default function TabsLayout() {
  const { user } = useSession();
  const roles = user?.memberships.map((m) => m.role) ?? [];
  const isVerifier = roles.includes('VERIFIER');
  // A verifier-only or staff-only account has no awards of its own: do not show an empty Projects tab.
  const hasProjects = roles.some((r) => r === 'RECIPIENT' || r === 'SPONSOR') || !!user?.can_create_program;
  // A protected tab is not a route at all, so the first allowed one opens first.
  const showProjects = hasProjects || (!isVerifier && !user?.is_staff);

  return (
    <Tabs screenOptions={{ headerShown: false, animation: 'fade' }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Protected guard={showProjects}>
        <Tabs.Screen name="index" />
      </Tabs.Protected>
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
